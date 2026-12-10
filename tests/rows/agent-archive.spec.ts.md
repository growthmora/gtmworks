file: `agent-archive.spec.ts`
promise: A Manager turns on archiving of an Agent's idle Conversations under its Conversations group, sets the days and saves with the bar; the Agent's own profile holds both keys and the Company log names the change; reloaded, the page shows what the Engine holds.
promise: A Conversation idle past the limit reads as archived with the Engine's own mark after its sweep and is restored from its own page; a fresh one stays.
promise: A Contributor sees no control, and the server refuses their read and their save.
promise: (#1470)
runtime: —
also guarded by: agent-archive.test.mjs (the service)
also guarded by; supabase/tests/agent_settings.sql (the log row)
also guarded by; docs/engine-probes/session-auto-archive.md (the pinned Engine's own sweep)
decision: new

## Cases

| `agent-archive.spec.ts` "a Manager turns it on at 7 days and saves with the bar: the Agent's own profile holds both keys and the log names the change" | stays | A real save through the page and the route onto the Agent's Engine profile (#1470): the Engine's own off and three days read read-only while off, a day count that is not whole days (a million, 1.5) put back to the last whole one rather than reshaped, the switch and the days saved with the bar, a bad archive beside a good About refused before either is written, both keys in the profile with every other key kept, one log row with Off and the days, and the saved values read back after a reload. The service: `agent-archive.test.mjs`. |
| `agent-archive.spec.ts` "a Conversation idle past the limit reads as archived with the Engine's own mark, and is restored as any other" | stays | The Engine's sweep through to the person's lists (#1470): after one tick of the fake Engine's sweep, which `docs/engine-probes/session-auto-archive.md` proved the pinned release runs, the idle Conversation is in All conversations' Archived list and out of the others, the fresh one is not, and the restore from its own page clears the Engine's mark. |
| `agent-archive.spec.ts` "a Contributor sees no control, and the server refuses their read and their save" | stays | Permissions through the page and the server (#1470): a Contributor shown the Agent gets no Conversations group and no switch, the part's read and the save are refused, and the Engine keeps what the Manager saved; `supabase/tests/agent_settings.sql` checks the Roles in the database. |
