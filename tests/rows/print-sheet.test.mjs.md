file: `print-sheet.test.mjs`
promise: The app loads the sheet that says how a page looks on paper, and every rule of it is inside `@media print`, so none reaches the screen (#5419).
runtime: 0.1 s
also guarded by: print.test.tsx (what a printed page holds)
decision: new (#5419)
