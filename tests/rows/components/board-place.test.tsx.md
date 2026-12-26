file: `components/board-place.test.tsx`
promise: The Kanban board opens again as far along and with the same Task at the top of each column as it was left, one past the first Tasks drawn too, each board with its own place; one not seen yet opens at its start (#5353).
promise: That Task keeps its place when others came above it; a column whose Task is gone is as far down as it was, or at its end; and a browser that keeps nothing opens the board at its start (#5353).
runtime: 3 s
also guarded by: `board-places.spec.ts` (both boards in the running app, by a tab, by Back and after a reload)
decision: new (#5353)
