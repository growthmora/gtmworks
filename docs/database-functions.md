# What each switched-off group takes with it

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. `tests/database-functions.test.mjs` fails when a function is neither staying nor leaving, when something that stays names a switched-off table or column, when product code calls a function that leaves, or when the list of known offenders holds an entry (#1090, #1094, #1100, spec #1089).

A database function **stays** when product code calls it, or a trigger or policy of a table that stays runs it, and so does every function those call in turn. Every other function **leaves** with the group, or groups, of the switched-off tables it names, or whose trigger or policy on a switched-off table runs it. A trigger or policy of a table that stays stays; one of a switched-off table leaves. The list of known offenders is empty: no function, trigger or policy that stays names a switched-off table or column, and the check refuses an entry added to it (#1094, #1100). A function and its overloads are one name, a table is switched off when the register puts it in the group `off`, and a function that names tables of more than one group appears under each.

Each group has a page of its own, and this index holds no count, so a ticket that adds a function product code calls changes no page, and tickets that touch different groups meet in no generated file (#1271). The totals of what stays and what leaves are the diagnostic of `node --test tests/database-functions.test.mjs`.

## Groups

- [The old board](database-functions/old-board.md): guarded by `tests/old-board-off.test.mjs`
- [The old Conversation record](database-functions/old-conversation.md): guarded by `tests/old-conversation-off.test.mjs`
- [Channels](database-functions/channels.md): guarded by `tests/channels-off.test.mjs`
- [The Company's old stored choices](database-functions/stored-choices.md): guarded by `tests/old-company-choices-off.test.mjs`
- [The features ADR 0033 item 6 removes](database-functions/removed.md): guarded by `tests/removed-off.test.mjs`
- [The record of old installs](database-functions/agent-row.md): guarded by `tests/agent-row-off.test.mjs`
- [The records of a profile's set-up](database-functions/profile-records.md): guarded by `tests/profile-records-off.test.mjs`
- [The second record of an Agent's profile](database-functions/agent-profiles.md): guarded by `tests/agent-profiles-off.test.mjs`
- [A Conversation's own model](database-functions/conversation-model.md): guarded by `tests/conversation-model-off.test.mjs`
- [The record of a removed Agent's kept profile](database-functions/profile-leftovers.md): guarded by `tests/agent-profile-leftovers-off.test.mjs`
- [A Conversation's own archive mark](database-functions/conversation-archive.md): guarded by `tests/conversation-archive-off.test.mjs`
- [No switched-off table (unreached by current code)](database-functions/none.md)
- [Known offenders](database-functions/known-offenders.md): the list in `tests/database-offenders.json`
