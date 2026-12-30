file: `components/card-window-work.test.tsx`
promise: The Task's window says why a Run failed and opens the Worker log; a note restarts a running Task in one press and stays with where it stopped when a step fails; a running Task's Agent is changed after a question; the comment field says when the Agent reads it; blocks and failures show above zero only; a warning offers the acts the Engine gives it, and none to a Viewer; the latest summary shows before a Task is done and a done one with none says so; a child opens, and says it has no result; the log keeps up by itself and shows its size; the dispatcher's steps are off at first; the id, title and folder are copied from the menu (#4908).
runtime: —
also guarded by: company-card.test.mjs and company-card-recovery.test.mjs (the server's side), kanban-task-window.spec.ts, kanban-task-recovery.spec.ts
decision: new (#4908)
