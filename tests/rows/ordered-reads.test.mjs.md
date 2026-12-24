file: `ordered-reads.test.mjs`
promise: No screen draws a read of its state as it lands (#4455, spec #2749, ADR 0063): each `fetch` that reads in a component or a hook, each call there of a module's own function that reads, and each `api('GET', …)` of the Plan board's page is asked through an order (`ask` or `take` of `lib/read-order.ts`, the Plan board's `page/read-order.js`), read with TypeScript's parser (`scripts/ordered-reads.mjs`); one that is not fails naming the file, the line and what to use.
promise: The reads of before are in `scripts/ordered-reads-waiting.json`, which only shrinks, and a read whose answer no screen draws is listed in the script with its reason.
runtime: 2.4 s
also guarded by: components/reads-in-order.test.tsx; the disorder run (`.github/workflows/disorder.yml`)
decision: new (#4455)
