file: `components/card-window-choices.test.tsx`
promise: An Agent or a Business line chosen in the Task window shows at once, and gives way to what the Task has (#4210)
promise, the window with its routes answered by the test: once the choice is saved, a read of the Task asked after it is drawn, though someone else gave the Task another Agent or line before that read.
runtime: 2 s
also guarded by: kanban-card.spec.ts (a choice made in the window reaches the Engine)
decision: new (#4210)
