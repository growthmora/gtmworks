file: `components/board-quiet.test.tsx`
promise: What is the same on every row of a Kanban list is said once (#4457): a lane's head names the Agent and its tiles do not, a Task waiting on the reader says so by its symbol alone, the attention list draws a severity only where its rows differ, and an archive confirmation says what stops once above the Tasks it is true of.
runtime: 1 s
also guarded by: kanban-face.spec.ts, kanban-waiting.spec.ts, kanban-archive.spec.ts (the board through the app)
decision: new (#4457)
