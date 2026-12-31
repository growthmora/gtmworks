file: `plan-board-drag-redrawn.test.mjs`
promise: A list or a Plan card pressed just before the board is drawn again is still carried, as the board shows it now, by its id, and saved where it is dropped; one that left the board drags nothing (#5765, ADR 0064)
runtime: 0.4 s
also guarded by: `plan-board-list-menu.spec.ts` and the disorder run (`.github/workflows/disorder.yml`)
decision: new (#5765)
