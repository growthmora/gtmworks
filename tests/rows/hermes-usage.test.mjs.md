file: `hermes-usage.test.mjs`
promise: A stopped run keeps the tokens Hermes reported; a run with no or a malformed report has unknown usage, never zero.
promise: A usage report with cache tokens counts them as input and names the cache read, and one without them counts as before (#2143).
promise: A profile's tokens and cost over the last days are read from Hermes's usage analytics with its per-day and per-model rows: the Engine's estimated and actual cost in total, per day and per model (#347, #32, #3369).
runtime: 0.4 s
also guarded by: usage.spec.ts
also guarded by; hermes-runs.test.mjs and engine.test.mjs (a completed run's tokens)
decision: keep
decision; 2 duplicate cases removed (#81, below)
