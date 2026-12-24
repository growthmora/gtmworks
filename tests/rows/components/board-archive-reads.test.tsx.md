file: `components/board-archive-reads.test.tsx`
promise: The archived list's reads in the browser (#2984; the store ADR's point 5): a "Show more" asked before the list is read again after a restore, and answering after that read, never puts the older list back over the newer one
promise: The list is read from its start each time, as far as it was read: a restore far down it leaves the reader there, a Task restored by someone else makes "Show more" skip none, and another search begins again at fifty
runtime: 0.7 s
also guarded by: kanban-archive.spec.ts (the archived list through the app)
decision: new (#2984)
