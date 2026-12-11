file: `projects-off.spec.ts`
promise: The Projects page is gone (#1034, spec #1032): a project is the name a Card's work goes under, which the Engine keeps, so the account menu's "More sections" has no entry for the page and an old address of it opens the board.
runtime: —
also guarded by: components/account-menu.test.tsx and sidebar.test.mjs (no Projects entry)
also guarded by, kanban-card-edit.spec.ts and kanban-lines.spec.ts (the board still filters by a Task's Business line)
decision: new (#1034)

## Cases

| `projects-off.spec.ts` "the Projects page has no entry, and an old address of it opens the board" | stays | Navigation through the server (#1034): the account menu the Shell draws has no Projects entry, and the old address is redirected by the page. |
