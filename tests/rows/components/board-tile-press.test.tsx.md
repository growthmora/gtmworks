file: `components/board-tile-press.test.tsx`
promise: A press on any mark of a Kanban Task's tile (priority, warning, comments, links, age, progress) opens the Task (#5185): once, with the keys held, as a press on its title; the box that chooses the Task stays its own;
promise, in Inbox, where the title is a plain link, a press on a mark follows it.
runtime: 2 s
also guarded by: kanban-face.spec.ts (each mark's tooltip stands above the title's link)
decision: new (#5185)
