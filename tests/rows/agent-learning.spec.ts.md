file: `agent-learning.spec.ts`
promise: An Agent's Learning tab shows what it learned and when, newest first; a writer teaches it through a chat with /refine, /learn or /bundles written in the box for them to send; an Administrator pauses, resumes and runs its curator, each in the Activity log (#3707).
promise: A Manager pauses, resumes and runs it from the tab too, as /curator in a chat allows them, each act one Company log row the Activity log reads (#3736).
promise: A Viewer reads what it learned and its curator, is offered no teaching, and the server refuses their curator changes (#3707).
runtime: 6 s
also guarded by: engine-memory-curator.test.mjs (the journey's order and the curator's calls, no browser); said-command.test.mjs (only the three commands are ever written)
decision: new (#3707)

## Cases

| `agent-learning.spec.ts` "an Administrator reads what an Agent learned, teaches it through a chat, and pauses, resumes and runs its curator" | stays | Added with #3707. Only a browser shows the journey drawn from the Engine's learning graph in time order, Open my last chat reaching the person's own last chat (read with their session) with /refine in its box and the address cleaned, Make the Skill opening a new chat with /learn and the place in its box and nothing sent, and the curator's Pause, Resume and Run now changing the Agent's own profile, each act one Company log row. |
| `agent-learning.spec.ts` "a Viewer reads what an Agent learned and its curator, and is offered nothing that teaches or changes it" | stays | Added with #3707. The page draws no teaching or bundles section for a Viewer and the curator's buttons disabled with the note that only a Manager or an Administrator changes it, and the route itself refuses their pause and run (403), so the Engine's curator is never asked to change. |
| `agent-learning.spec.ts` "a Manager pauses, resumes and runs an Agent's curator from its Learning tab, each act one Company log row" | stays | Added with #3736. Only a browser shows the tab offering a Manager the curator's buttons that /curator in a chat already offers them, the route taking their pause, resume and run (it answered 403 before), each act one held change logged as `curator_paused`, `curator_resumed` or `curator_run` with the Manager as actor, a resume of a running curator logging nothing, and the Activity log reading the row. |
