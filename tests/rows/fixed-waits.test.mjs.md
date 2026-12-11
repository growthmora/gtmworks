file: `fixed-waits.test.mjs`
promise: No test waits a fixed time or a fixed count of steps (#1222, vault decision 0100; #2752, spec #2749): a `waitForTimeout` call, a `setTimeout` (bare, or on `window` or `globalThis`) given a delay inside a `new Promise`, or an awaited `setTimeout`, in any `.ts` file under `tests/` but the component tests; and, in those and in the component tests (`.ts` and `.tsx` under `tests/components/`), a loop bounded by a number written in the test that also tests something else or awaits a fake clock or a frame (`step < 200 && seen.length < 14`), read with TypeScript's parser (`scripts/fixed-waits.mjs`). A test waits on a region's `aria-busy="false"` (`tests/settled.ts`) instead
promise, fails `fast` past `fixedWaitExceptions`, the waits written on 2026-12-03 and the loops on 2026-12-11, a list that only shrinks: an entry no longer written fails too.
runtime: 0.6 s
also guarded by: none
decision: new (#1222)
