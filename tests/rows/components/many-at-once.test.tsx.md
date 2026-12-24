file: `components/many-at-once.test.tsx`
promise: Archiving, moving, deleting or restoring more Tasks than one call takes, or more Conversations, reaches them all a part at a time; the line says how many it did, an Undo puts them all back, a second press asks for none of them again, the ones no answer came for are named, and a Task that began work meanwhile is asked about with the ones after it alone.
runtime: 1.2 s
also guarded by: kanban-archive.spec.ts, kanban-bulk.spec.ts (the acts through the app)
decision: new
