file: `board-places.spec.ts`
promise: A Plan board and a Kanban board open again where they were left, as far along and with the same card at the top of a list, by their tabs, by Back and after a reload (#5353).
runtime: 12 s
also guarded by: `components/board-place.test.tsx` (what is kept, and where it puts a column that changed meanwhile)
decision: new (#5353)

## Cases

| `board-places.spec.ts` "a Plan board and a Kanban board open again where they were left, by their tabs, by Back and after a reload" | stays | New (#5353): the Plan board's page is loaded anew in its frame each time, and the Kanban board is drawn by the router; both meet the tab's own storage only in the running app. |
