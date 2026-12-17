file: `vitest-unfinished.test.mjs`
promise: The component tests' unfinished-files reporter (`scripts/vitest-unfinished.mjs`) keeps `$LEDGER/components-unfinished.json` whole as the run goes: an empty list before any file runs, each file started and not ended in the order it started, with the last of its tests reported started (the suites it sits in and its line), and none once every file ended; with no `$LEDGER` it writes nothing (#3690).
runtime: 0.1 s
also guarded by: `full-suite-tickets.test.mjs` (the list read and named)
decision: new (#3690)
