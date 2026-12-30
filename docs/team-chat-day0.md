# The Team chat's day-0 reading: Members' messages in Team chats against private Conversations

Spec #2076 judges the Team chat change by one number ([ADR 0041](adr/0041-pressing-an-agent-opens-its-team-chat-and-gtmworks-watches-it-inside-the-engine.md),
item 11): **the share of Members' messages to Agents that are written in Team chats, against private Conversations**, on
the Company whose Members use the Team chat most, two weeks after the spec's last ticket ships. This file is how that number is read, so the day-0 reading (#2079)
and the reading two weeks after ship are the same count over the same kind of window. gtmworks keeps no counter for it: each
side is read from where it already lives, never stored. Counts only, no names, no words.

```
share = team_chat_messages / (team_chat_messages + private_messages)
```

The window is the 14 days ending when the reading is made. The day-0 reading is made when #2079 merges. Both counts use the
one moment, fixed before either runs, as the window's end: `READ_AT=$(date -u +%s)` (seconds), and its ISO form
`<reading time>` below (`date -u -d @$READ_AT +%Y-%m-%dT%H:%M:%SZ`). The window is `<reading time>` minus 14 days up to
`<reading time>`, in both.

## The Team chat side, in the install's database

A Member's message in an Agent's Team chat leaves one row of `team_chat_writers` (who wrote it, by the Engine's delivery id;
#1027). The row is written after the send's answer and a failed write is dropped (`app/api/team-chat/route.ts`; a row never
written shows the message as a Member's with no name), so **this is a count of writer rows, a floor of the Team chat
messages and not their total**: a reading of 0 means no row, and the day-0 reading, taken before the Team chat ships, is 0
because the page does not exist yet. For the reading after ship, read it beside the Engine's own count: the user rows of
each Agent's Bot Chat session whose `platform_message_id` begins `bot:` (a Member's message, or another Agent's, which this
count cannot tell apart), which is the ceiling. A gap between floor and ceiling is reported with the share, not hidden. Run
the SQL on the install's database as its owner. `<company>` is that Company's id:
`select id from public.companies where name = '<its name>'`.

```sql
select count(*) as team_chat_messages, count(distinct person_id) as members
from public.team_chat_writers
where company_id = '<company>'
  and created_at >= '<reading time>'::timestamptz - interval '14 days' and created_at <= '<reading time>'::timestamptz;
```

## The private Conversation side: the Engine's own record

A private Conversation's messages are the Engine's alone since #883 (`conversation_messages` is switched off), so they are
counted in the Company's Engine, in the session each Conversation is. First, in the database, the Conversations' sessions
by the Engine profile of the Agent they are with (`hermes_agents.profile`: the main Agent's is not `ag-<id>`), as one JSON
object (a Conversation whose Agent was deleted has no profile and is left out):

```sql
select coalesce(jsonb_object_agg(profile, ids), '{}'::jsonb)
from (select a.profile, jsonb_agg(c.hermes_session_id) as ids
      from public.conversations c
      join public.hermes_agents a on a.id = c.agent_id and a.company_id = c.company_id
      where c.company_id = '<company>' and c.hermes_session_id is not null
      group by 1) by_agent;
```

Then, with that object as `$SESSIONS`, in the Company's Engine (its container, `docker exec -i -e DAY0_SESSIONS="$SESSIONS"
<engine> /opt/hermes/.venv/bin/python - 14 $READ_AT`), the Python below on its standard input. It opens each profile's own
`state.db` read-only and counts the person's rows (`role = 'user'` with no `display_kind`, or the person's own `steer` and
`skill_invocation`; the Engine sets another `display_kind` on the rows it writes itself: a notification, a delegated task's
result, a note after a restart) written in the window, in
each Conversation's session and in the sessions the Engine went on in after it compressed one. The 14 is the window's days.

```python
import json, os, sqlite3, sys, time

days = float(sys.argv[1])
until = float(sys.argv[2])  # the reading time, the same moment the Team chat count used
since = until - days * 86400
total = 0
unread = 0
for profile, ids in json.loads(os.environ['DAY0_SESSIONS']).items():
    home = '/opt/data' if profile == 'default' else f'/opt/data/profiles/{profile}'
    try:
        db = sqlite3.connect(f'file:{home}/state.db?mode=ro', uri=True)
    except sqlite3.Error:
        unread += 1
        continue
    marks = ','.join('?' * len(ids))
    # A Conversation's session, and the sessions the Engine went on in after it compressed one.
    total += db.execute(f"""
        with recursive tree(id) as (
            select id from sessions where id in ({marks})
            union
            select s.id from sessions s
              join tree t on s.parent_session_id = t.id
              join sessions p on p.id = t.id and p.end_reason = 'compression')
        select count(*) from messages
        where session_id in (select id from tree) and role = 'user' and timestamp >= ? and timestamp <= ?
          and (display_kind is null or display_kind in ('steer', 'skill_invocation'))""",
        [*ids, since, until]).fetchone()[0]
print(json.dumps({'private_messages': total, 'profiles_unread': unread}))
```

It prints `{"private_messages": <n>, "profiles_unread": <k>}`: the count, and how many profiles had no `state.db` to read
(a profile that is gone), which should be 0 for the count to be whole.

## What it counts and what it leaves out

- **Counted:** each message a person sends in a Team chat or a private Conversation, in the window. A message with a file
  is one message.
- **Left out:** the Agent's own messages and the Engine's own rows, and every message of a Conversation whose Agent was
  deleted.
- **Read the same way both times:** the reading two weeks after ship runs these same three steps over its own 14 days.
