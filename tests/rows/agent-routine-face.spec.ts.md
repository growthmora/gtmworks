file: `agent-routine-face.spec.ts`
promise: A running Routine is its Agent's work with no table and no worker loop (#1035, spec #1032): on the fake Engine, an Agent's face shows working while one of its Routines is listed as running and stops once it ends; the sidebar's poll answers at once while the Engine's Routine read is held for five seconds; and with no browser polling the Engine is asked for no Routine.
runtime: 83 s
also guarded by: routine-runs.test.mjs (the web read and the two-minute answer)
also guarded by, supabase/tests/agent_face_states.sql (the database's own state read, unchanged)
decision: new (#1035)

## Cases

| `agent-routine-face.spec.ts` "a Routine the Engine lists as running shows its Agent working in the sidebar, and stops once it ends" | stays | The Engine holds the run and the sidebar's poll crosses the app, the held answer and the Engine: only the whole app shows the face working and then idle. |
| `agent-routine-face.spec.ts` "the sidebar's poll answers at once while the Engine's Routine read is held for five seconds" | stays | The poll's speed against a held Engine read is what the ticket promises: only the real route, its held answer and the fake Engine's delay show it never waits, with the timed poll being the one that starts the held read. |
| `agent-routine-face.spec.ts` "with no browser polling, the fake Engine is asked for no Routine" | stays | That an idle install does no work is only proved by the Engine's own requests with the worker running and no page left open. |
