file: `fixed-waits.test.mjs`
promise: No browser test waits a fixed time (#1222, vault decision 0100): a `waitForTimeout` call, a `setTimeout` (bare, or on `window` or `globalThis`) given a delay inside a `new Promise`, or an awaited `setTimeout`, in any `.ts` file under `tests/` but the component tests, read with TypeScript's parser (`scripts/fixed-waits.mjs`)
promise, fails `fast` past `fixedWaitExceptions`, the waits written on 2026-12-03, a list that only shrinks: an entry no longer written fails too.
runtime: 0.6 s
also guarded by: none
decision: new (#1222)
