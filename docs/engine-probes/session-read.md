# A Conversation's own messages, read without landing in a sub-agent's session (#3534)

> **Since Hermes v1.1.0 (#4864) the Engine's own read lands right in every case below.** It passes over a sub-agent's row by the
> fact kept as the row was made (`created_source`), whatever became of its mark, and gives older rows their marks back as it
> migrates the store. gtmworks's plugin no longer walks for itself: it asks the Engine where a resume lands (`session_store.py`
> `landing`) and reads there, and keeps what the Engine's route does not answer (the sections after the table). The words and
> the table below are what v0.23.0 did, and why the plugin's read was made; the output at the end is v1.1.0's.
>
> **Reading a very long Conversation whole is slower on v1.1.0**, measured on one machine, one image after the other: its
> display read checks each message for a copy a compaction made. The oldest of 10,000 messages is found in 1.2 s (0.2 s on
> v0.23.0) and the files of 10,000 messages are listed in 4.8 s, in three answers (1.3 s). A page of 50 stays under 0.1 s, and
> which of 200 sessions name a file takes 63 ms, as before.

**The plugin's read lands where the Engine's own does for every session but one a sub-agent ran under, and there it
lands on the Conversation's own session.** The Engine's read of a session's messages (`GET
/api/sessions/<id>/messages`, `hermes_cli/web_routers/sessions.py` `get_session_messages`) reads the session its resume
would land on: `resolve_resume_session_id` (`hermes_state_messages.py`) follows the compression chain to its tip, then
walks `parent_session_id` forward, the newest child at each step, to the deepest session holding messages. A sub-agent's
child is passed over only by the `_delegate_from` mark on its `model_config`, and a live sub-agent row was seen without
it (`conversation-socket.md`, section 8; #3400). gtmworks's plugin answers the same read
(`GET /api/plugins/gtmworks/session-messages?profile=&session=&limit=&offset=&include_compacted=&inline_images=`,
`lib/engine/gtmworks-plugin/session_reads.py`) with the Engine's own steps and one more condition: a child whose own row
says a sub-agent made it (`source = 'subagent'`) is never taken, marked or not, holding rows or not.

Measured on 2026-12-16 on `nousresearch/hermes-agent:v0.23.0@sha256:adb7890916de63245523492be8f68f9d2095fecbec4e2a6dab7960381f0fc002`,
the image `scripts/engine-template.yml` pins, unmodified, with this release's managed configuration and gtmworks's plugin
where the template mounts them. Each case's sessions are written with the Engine's own store (`SessionDB` on the
profile's `state.db`: `create_session`, `append_message`, and `publish_compression_child` for the compressed case, the
call `agent/conversation_compression.py` `_publish_rotated_compaction` makes), 98 rows each (two pages of 50) with words
of their own. The Engine's route reads both pages first, before any sub-agent child exists: that is the truth. Then the
sub-agent children are added (`source: subagent`; only `marked` carries `_delegate_from`), the plugin's first page is
read, one more empty sub-agent child is added under the session it landed on, newer than every other, and the plugin's
second page is read.

| Case | The sessions | Engine before | Engine after | Plugin, both pages | Plugin's 98 rows are the truth, in order |
| --- | --- | --- | --- | --- | --- |
| alone | a session, no child | itself | itself | itself | yes |
| unmarked | a sub-agent child with 7 rows, no mark | itself | **the sub-agent's** | itself | yes, no sub-agent row |
| marked | the same child with its mark | itself | itself | itself | yes |
| nested | parent → continuation (`api_server`) → unmarked sub-agent with rows | continuation | **the sub-agent's** | continuation | yes |
| sibling | parent → continuation, and a newer empty unmarked sub-agent of the parent | continuation | **the parent** | continuation | yes |
| hop | root → middle → tip, and a newer empty unmarked sub-agent of the middle | tip | **the middle** | tip | yes |
| squeezed | a compressed session's continuation with an unmarked sub-agent with rows | continuation (100 rows with its ancestor's) | **the sub-agent's** | continuation | yes, 100 rows |

Two lines more: with no sub-agent anywhere the plugin's first page is the Engine's, every field of every row; and a
session the store does not hold is the route's 404 `{"detail":"Session not found"}`, as the Engine's is.

The bold cells are the Engine's read going wrong: into the sub-agent's rows (#3400, which gtmworks then drew as nothing,
#3447), or, worse because nothing tells, to an older session of the lineage when the newest child is an empty sub-agent's
(the sibling and hop cases; a read across two pages then joins two sessions' rows). The plugin's column is the fix.

**Which row holds a message now (#4477).** The socket names a person's message by its row number alone
(`prompt.submit`'s `user_row_id`), and the Engine can write a session's rows again in the middle of a Turn:
`replace_messages` with `archive_dropped` (`hermes_state_messages.py`) leaves the old rows, `active = 0`, and inserts each
message again under a new number with the same `message_uid` and time. So `GET
/api/plugins/gtmworks/session-rows?profile=&session=&row=` answers, for each row asked, its `message_uid` and the active row
of the session that has it (null when a cut took the message). Read in code on the pinned Engine, not measured: the column,
its index and `replace_messages`; the plugin's own test runs the read on a store of that shape
(`tests/plugin-session-reads.test.mjs`).

**Which Conversations ended with a question (#4434).** The side panel asks the same walk for one row a session: the
newest message of the Agent's where the next Turn would be written, whether it ends with a question mark, and whether the
person wrote after it (`POST /api/plugins/gtmworks/session-words`, `session_reads.py` `last_words`). Measured on 2026-12-23
on the same image: twenty sessions, one of 1,501 messages, take a median of 10.0 ms and at most 16.2 ms over HTTP in 50
reads. SQLite reads it by the Engine's index on `(session_id, id)`, with no scan and no sort. The read writes nothing: the
store's mark, which the session list gives, is the same after it. A message that only says the Agent has nothing to say
(`NO_REPLY`, #4679) is looked past to the words before it, and a marker closing a real message is dropped, by the Engine's own
rule (`gateway/response_filters.py`), which the dashboard's process imports: measured on 2026-12-25.

**Which reply asked (#5560).** The same row tells of a question whether a finished reply asks it, for the Inbox's chats that ended on
a question: `tool_calls` and `finish_reason` (words beside a call are no reply), the stop's mark, `message_uid` and `timestamp`. Read
in code on the v1.1.0 image, not measured: the columns, in `persistence/sqlite/_schema_ddl.py`.

**Which left the person's message with no answer (#5385).** The same row tells it: the newest message of the Agent's is the
boundary the Engine closes a failed Turn with (`display_kind: failed_turn`, `conversation-socket.md` 15.3), nobody wrote after
it, and it carries no mark of its person's stop (`stopped-turn.md`). Measured on 2026-12-27 on the v1.1.0 image. Not told: a
Turn the Engine ends with no boundary, for a context too long for the model (`agent/conversation_loop.py`
`_close_durable_failed_turn` leaves those out); its last row is the person's own message, as while a Turn is still at work.

**One message, however long ago it was written (#4414).** A file a message names is opened from the message, which gtmworks
names by a number (the start of its uid's SHA-1) or, for a reaction, by its row. The plugin answers the messages a page
shows that have it, each with how many are newer (`GET /api/plugins/gtmworks/session-message?profile=&session=&message=&below=`,
or `&row=`; `session_reads.py` `find`), read through the Engine's own `get_messages`, so what a page shows once is found once,
in its place. Measured on 2026-12-23 on the same image against the pages the plugin serves: a session of 10,000 messages, one
compressed after 3,000 whose tail its child holds too, and the nested, sibling and squeezed cases, each message picked across
the whole session. The oldest of 10,000 takes a median of 205 ms over HTTP, and one before the compression 70 ms.

**The files of a Conversation, however long it is (#4482).** The Files tab lists what the messages of a session name. The
plugin reads the session whole through the Engine's own `get_messages`, 500 messages at a time (a compressed one once), and
answers only the rows the list is drawn from (`GET /api/plugins/gtmworks/session-files?profile=&session=&skip=`,
`session_reads.py` `files`): each row that may name a file, whole, with what answered the calls beside it, and the opening
words of the messages that say whose turn it was and how it ended. An answer stops at 2 MB and says `more`, so the older
rows are asked for next. Measured on 2026-12-23 on the same image against the pages the plugin serves: a session of 10,000
messages takes a median of 1.5 s in three answers.

**Which Conversations name a file at all (#4814).** The Library of a year asks this of up to 200 sessions at once and reads
whole only the ones told (`POST /api/plugins/gtmworks/sessions-with-files`, `session_reads.py` `with_files`): the Agent's
words of a session and of the ones it was compressed from, looked through for the marks `files` looks for. Measured on
2026-12-24 on the same image: 200 sessions of 40 messages take a median of 63 ms, and a file named before a compression
is told under the session its Conversation holds.

What the probe does not see: every session here starts at its own second, so a change to how the Engine orders two
children that start at the same time (its tie-break) would pass unseen while the plugin keeps the old order; and the
sibling and hop cases stand for every layout of an empty sub-agent's row, not each one. The `alone` control is read
before the late children are added, and keeps none.

What the plugin leans on, each checked by this probe at a pin bump: `hermes_state_compression._CHAIN_STEP_SQL` (the
compression chain's step, holding one `ORDER BY`, before which the condition is put; the plugin refuses to read when it
holds another number), `_CHAIN_CAP`, `hermes_state_common._sql_json_extract`, `_legacy_reset_child_sql` and
`_RESET_END_REASONS_SQL` (the child step of `resolve_resume_session_id`, written out in the plugin as the Engine writes
it), `SessionDB.get_session`, `_read_ctx` and `get_messages(..., latest=True, include_compacted=, include_ancestors=True)`,
for the question, the `messages` columns `role`, `content`, `active`, `display_kind` and the index
`idx_messages_session_id`, and `SessionDB._decode_content`; for which sessions name a file, `role`, `content`, `active` and `compacted`; for one message, `SessionDB._resume_lineage_ids` and the
`messages` columns `message_uid`, `active` and `compacted`; and the route module's `_with_db`, `_project_for_display`, `_history_profile_home` and `_serving_profile`.

Run it again with `sh docs/engine-probes/session-read/run.sh` (about a minute). On a rootless Docker run it as
`STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/session-read/run.sh`.

```
1 alone: the Engine's read before any sub-agent child landed on: the asked session
1.1 alone: the Engine's read now lands on: the asked session
1.2 alone: the plugin's two pages land on: the asked session, the asked session
1.3 alone: the plugin's two pages are the Engine's first read, row for row, in order: true (98 rows; a sub-agent's row among them: false)
2 unmarked: the Engine's read before any sub-agent child landed on: the asked session
2.1 unmarked: the Engine's read now lands on: the asked session
2.2 unmarked: the plugin's two pages land on: the asked session, the asked session
2.3 unmarked: the plugin's two pages are the Engine's first read, row for row, in order: true (98 rows; a sub-agent's row among them: false)
3 marked: the Engine's read before any sub-agent child landed on: the asked session
3.1 marked: the Engine's read now lands on: the asked session
3.2 marked: the plugin's two pages land on: the asked session, the asked session
3.3 marked: the plugin's two pages are the Engine's first read, row for row, in order: true (98 rows; a sub-agent's row among them: false)
4 nested: the Engine's read before any sub-agent child landed on: k
4.1 nested: the Engine's read now lands on: k
4.2 nested: the plugin's two pages land on: k, k
4.3 nested: the plugin's two pages are the Engine's first read, row for row, in order: true (98 rows; a sub-agent's row among them: false)
5 sibling: the Engine's read before any sub-agent child landed on: k
5.1 sibling: the Engine's read now lands on: k
5.2 sibling: the plugin's two pages land on: k, k
5.3 sibling: the plugin's two pages are the Engine's first read, row for row, in order: true (98 rows; a sub-agent's row among them: false)
6 hop: the Engine's read before any sub-agent child landed on: t
6.1 hop: the Engine's read now lands on: t
6.2 hop: the plugin's two pages land on: t, t
6.3 hop: the plugin's two pages are the Engine's first read, row for row, in order: true (98 rows; a sub-agent's row among them: false)
7 squeezed: the Engine's read before any sub-agent child landed on: t
7.1 squeezed: the Engine's read now lands on: t
7.2 squeezed: the plugin's two pages land on: t, t
7.3 squeezed: the plugin's two pages are the Engine's first read, row for row, in order: true (100 rows; a sub-agent's row among them: false)
8 alone: the plugin's first page and the Engine's, every field of every row, equal: true
9 a session the store does not hold, on the plugin's route: 404 {"detail":"Session not found"}
10 english: it ended with a question nobody answered: true
10 arabic: it ended with a question nobody answered: true
10 bold: it ended with a question nobody answered: true
10 bracket: it ended with a question nobody answered: true
10 parts: it ended with a question nobody answered: true
10 said: it ended with a question nobody answered: false
10 answered: it ended with a question nobody answered: false
10 noted: it ended with a question nobody answered: true
10 silent: it ended with a question nobody answered: false
10 reacted: it ended with a question nobody answered: false
10 closed: it ended with a question nobody answered: true
10 refused: it ended with a question nobody answered: false
10 cut: it ended with a question nobody answered: false
10 stopped: it ended with a question nobody answered: false
10 again: it ended with a question nobody answered: false
10 later: it ended with a question nobody answered: false
10 long: it ended with a question nobody answered: true
10 carried: it ended with a question nobody answered: true
10 helped: it ended with a question nobody answered: false
10 reacted: its last words, past the Agent's sign that it has nothing to say: Which one?
10 closed: its last words, past the Agent's sign that it has nothing to say: Shall I send it?
10 refused: its last Turn left the person's message with no answer: true
10 cut: its last Turn left the person's message with no answer: true
10 stopped: its last Turn left the person's message with no answer: false
10 again: its last Turn left the person's message with no answer: false
10 later: its last Turn left the person's message with no answer: false
10 english: its last Turn left the person's message with no answer: false
11 a session the store does not hold is told of: false
12 the store is as it was before the read, by the mark the session list gives it: true
13 how SQLite reads the last words: SEARCH m USING INDEX idx_messages_session_id (session_id=? AND id<?); CORRELATED SCALAR SUBQUERY 1; SEARCH later USING INDEX idx_messages_session_id (session_id=? AND id>?)
time the read of 27 sessions over HTTP, one of 1,501 messages, 50 times: median 15.8 ms, slowest 25.3 ms
14 find-long: 10000 messages; each of 9, by its number, by one drawn after it and by its row, is found as its page shows it, with its place: true
14 find-carried: 3003 messages; each of 9, by its number, by one drawn after it and by its row, is found as its page shows it, with its place: true
14 nested: 98 messages; each of 8, by its number, by one drawn after it and by its row, is found as its page shows it, with its place: true
14 sibling: 98 messages; each of 8, by its number, by one drawn after it and by its row, is found as its page shows it, with its place: true
14 squeezed: 121 messages; each of 9, by its number, by one drawn after it and by its row, is found as its page shows it, with its place: true
15 a number no message has: []
15 a session the store does not hold: 404 {"detail":"Session not found"}
15 no message named, and one named twice: 422, 422
time the oldest of 10,000, found over HTTP, 15 times: median 1182 ms, slowest 1446 ms
time one before a compression of 3,000, found over HTTP, 15 times: median 148 ms, slowest 415 ms
16 files-long: 10000 messages; each of the 400 that name a file, or answered a call beside one, is told as its page shows it, in order, and every message of the person's with them: true
16 files-long: told in answers: 3, the largest 2.0 MB
16 files-heavy: 2000 messages; each of the 80 that name a file, or answered a call beside one, is told as its page shows it, in order, and every message of the person's with them: true
16 files-heavy: told in answers: 1, the largest 1.1 MB
16 files-carried: 3003 messages; each of the 121 that name a file, or answered a call beside one, is told as its page shows it, in order, and every message of the person's with them: true
16 files-carried: told in answers: 1, the largest 1.3 MB
17 the files of a session the store does not hold: 404 {"detail":"Session not found"}
time the rows of the files of 10,000 messages over HTTP, 10 times: median 4822 ms, slowest 5463 ms
18 of 200 sessions, those that name a file: year-7, year-57, year-107, year-157
18 of the ones above: files-long, files-heavy, files-carried
time which of 200 sessions of 40 messages name a file over HTTP, 20 times: median 63 ms, slowest 78 ms
```
