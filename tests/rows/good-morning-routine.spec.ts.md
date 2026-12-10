file: `good-morning-routine.spec.ts`
promise: Good morning is a Routine of the main Agent with "send the result to the team chat" on, and its machinery is gone (#1030, spec #1017): on the fake Engine, the job the release before made (its marker, a daily time, delivered locally) is switched to the main Agent's team chat by the first start after the update, which makes the chat and keeps the job's time, zone and state, and a second start changes nothing; its run lands in the team chat as that Routine's result with the Agent's answer under it, and no Conversation is made for any Member; a Manager pauses, resumes, re-times and deletes it from the Routines list, each logged, and the main Agent's page names no Good morning; a Company made after the update has no switch to do and no job.
runtime: 35 s
also guarded by: good-morning-switch.test.mjs
also guarded by, supabase/tests/good_morning_switches.sql
also guarded by, team-chat-routines.spec.ts
decision: new (#1030)

## Cases
| `good-morning-routine.spec.ts` "the first start after the update turns the job's team chat switch on and keeps its time; a second start changes nothing" | stays | The worker's own pass on the lane's database and the fake Engine: only both together show the Company recorded once and the job left as the update found it on the second start. |
| `good-morning-routine.spec.ts` "its run lands in the main Agent's team chat with the Agent's answer, and opens no Conversation for any Member" | stays | The Engine delivers the run into the Bot Chat and the team chat page draws it, while the worker, with no Good morning loop, makes no Conversation: only the whole app with its worker shows both. |
| `good-morning-routine.spec.ts` "it is listed among the main Agent's Routines and paused, resumed, re-timed and deleted there; the main Agent's page has no row of it" | stays | Each change goes through the Routines list's route to the Engine's job and the Company log, as a person makes it. |
| `good-morning-routine.spec.ts` "a Company made after the update has no Good morning job and no switch to do" | stays | The update's switch rows are made by the migration for the Companies there were, so a Company made later is never switched and gtmworks makes no job for it. |
