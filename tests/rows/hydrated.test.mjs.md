file: `hydrated.test.mjs`
promise: Only `tests/hydrated.ts` reads the marks React leaves on a hydrated element (#1418): every other `.ts` file under `tests/` but the component tests waits for a control's handlers with its `hydrated(locator)`, so that detail lives in one place.
runtime: 0.3 s
also guarded by: none
decision: new (#1418)
