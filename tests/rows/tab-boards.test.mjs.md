file: `tab-boards.test.mjs`
promise: The names of the boards open as tabs are answered for the ones the person may see; one they may not, or that is gone, is null, and a kind whose read fails is left out (#5171).
runtime: —
also guarded by: board-tabs.spec.ts (the whole app)
decision: new (#5171)
