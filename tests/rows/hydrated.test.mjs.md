file: `hydrated.test.mjs`
promise: Only `tests/wired.ts` reads the marks React leaves on a hydrated element (#1418, #3226): every other `.ts` file under `tests/` but the component tests leaves that detail to it, as every act waits there for its control's handlers.
promise: No browser test waits for a control's handlers itself before it acts (#3226): no `.ts` file under `tests/` but the component tests calls `hydrated(`, `openRow(` or `menusReady(`.
runtime: 0.3 s
also guarded by: none
decision: new (#1418)
decision, extended (#3226)
