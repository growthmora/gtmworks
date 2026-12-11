file: `components/client-errors.test.tsx`
promise: An error thrown in the page is sent to `/api/client-errors` with its message, stack and page, from the listener its module attaches when it loads, before anything renders.
promise: (#218; the app-level reports stay in app.spec.ts)
runtime: 0.1 s
also guarded by: unit.test.mjs (what the endpoint logs and answers)
decision: new
