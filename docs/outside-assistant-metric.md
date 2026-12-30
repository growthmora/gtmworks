# The Outside assistant's metric: acts a week

Vault decision 0154 judges the Outside assistant ([ADR 0051](adr/0051-an-outside-assistant-acts-as-the-person-through-gtmworkss-gate.md))
by one number: **how many times a week a person gives an Agent work or answers one from an Outside assistant**, read two
weeks after it works on the live install. gtmworks keeps no counter for it. Every act made through `/mcp` writes one row of
`company_log` with `via` set to the assistant's name (#2135), and the number is a count of those rows, so it is read, never
stored. The Activity log screen shows the same rows as "from Claude", and the `read_activity_log` tool reads them as the
screen does (#2139).

Run it on the install's database as its owner (it reads every Company's rows; add `and company_id = '<id>'` for one
Company). `week` starts on Monday, in UTC, whatever the session's time zone. `acts` is the rows that week, `people` how many different Members made them:

```sql
select date_trunc('week', created_at at time zone 'UTC') as week, count(*) as acts, count(distinct actor_id) as people
from public.company_log
where via is not null
  and action in ('conversation_message')
group by 1
order by 1;
```

## What it counts

Only the acts that give an Agent work or answer one, and each only while it has a row of its own. `action in (…)` names
them, and a ticket that lets an Outside assistant make another such act adds its action to that list in this file, in its
own pull request:

| Act | `action` | Made by |
|---|---|---|
| A message in a private Conversation (start or send) | `conversation_message` | #2135 |
| A message in an Agent's Team chat | named by #2137 | #2137 |
| An answer to an Agent's question or Permission request | named by #2136 | #2136 |

A Card act (#2138) writes rows with `via` too and is left out on purpose: the decision counts work given and questions
answered, not the board kept true. A row made in the browser has no `via`, so it is never counted.
