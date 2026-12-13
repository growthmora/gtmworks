file: `components/board-archive-reads.test.tsx`
promise: The archived list's reads in the browser (#2984; the store ADR's point 5): a "Show more" asked before the list is read again after a restore, and answering after that read, never puts the older list back over the newer one
runtime: 0.5 s
also guarded by: kanban-archive.spec.ts (the archived list through the app)
decision: new (#2984)
