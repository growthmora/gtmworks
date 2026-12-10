file: `team-chat-routines.spec.ts`
promise: A Routine sends its result to its Agent's team chat, and its row opens its last result (#1029, spec #1017): a Manager turns the switch on, which makes the team chat and writes the Engine's own `deliver` setting on the job, read back after a reload and logged; the line about the extra reply shows under it in both languages; a Contributor sees that it sends and cannot change it; after a run the result is in the team chat as that Routine's with the Agent's answer under it and no wrapper, a silent run leaves nothing and a failed one leaves a line in plain words; with the switch off a run leaves nothing; any Member shown the Agent opens its last result, a silent run and one with no text each say so, and one not shown the Agent gets not found; no text column holds the setting or a result.
runtime: 60 s
also guarded by: team-chat.spec.ts (the team chat itself)
also guarded by, agent-details-routines.spec.ts and settings-routines.spec.ts (the Routine row)
also guarded by, fake-hermes.mjs (a Routine delivered into the Bot Chat as the probe measured it)
also guarded by, supabase/tests/routine_team_chat.sql (who turns the switch)
decision: new (#1029)

## Cases

| `team-chat-routines.spec.ts` "a Manager turns the switch on: the team chat is made, the job delivers to it, and it reads on after a reload; a Contributor cannot change it" | stays | New (#1029): the switch through the app's route, the database's Role check and log, and the Engine's own job setting; the Bot Chat made first; the line in English and Arabic; the Contributor's read-only line and refused request. |
| `team-chat-routines.spec.ts` "after a run the result is in the team chat as that Routine's, with the Agent's answer under it and no wrapper; a silent run leaves nothing and a failed one says so" | stays | New (#1029): Run now on the fake Engine with the switch on; the result drawn under the Routine's name, the Agent's answer after it, no wrapper text; a silent run adds nothing; a failed run is one plain line. |
| `team-chat-routines.spec.ts` "with the switch off a run leaves nothing in the team chat" | stays | New (#1029): the switch turned off is `local` on the job and logged, and a run adds nothing to the chat. |
| `team-chat-routines.spec.ts` "a Routine's row opens its last result for anyone shown the Agent; a silent run and a run with no text say so; a Member not shown the Agent cannot" | stays | New (#1029): a Contributor opens the row's last result in the Agent's details, read from the Engine each time; silent and empty runs in words; an Agent not shown to them is not found. |
| `team-chat-routines.spec.ts` "the database holds no delivery setting and no result" | stays | New (#1029): every text and JSON column of the public schema is searched for the results' words and the setting; since #1030 none is left out, as the Good morning worker that copied results into routine_results is gone. |
