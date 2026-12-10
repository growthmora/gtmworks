file: `components/waiting-board.test.tsx`
promise: "Waiting on you" is the Engine's board opened on its first column, which holds the reader's own Cards and rows and counts them, and leaves out a waiting Card that waits on someone else; there a Task's box shows the bulk bar and "Select all visible" takes only the Cards drawn, none waiting on someone else, while the board itself still draws and selects every waiting Card (spec #831, #846).
runtime: 1 s
also guarded by: board.spec.ts
also guarded by, kanban-waiting.spec.ts
decision: new
