file: `hermes-usage.test.mjs`
promise: A stopped run keeps the tokens Hermes reported; a run with no or a malformed report has unknown usage, never zero.
promise: A usage report with cache tokens counts them as input and names the cache read, and one without them counts as before (#2143).
promise: A profile's tokens over the last days are read from Hermes's usage analytics with its per-model rows and no price (#347, #32).
promise: Usage Insights (#3707 closing slice) carries the Engine's ranked tool and Skill use from its analytics payload beside tokens and cost.
promise, the sessions of a period come from the Engine's own list in one read, with only the columns Usage counts, and say when they are not all of them (#4237).
promise: A profile with a year of sessions before the period still has its price, its kinds of work and its hours; only a period longer than one answer is told as not whole.
runtime: 0.4 s
also guarded by: usage.spec.ts
also guarded by; hermes-runs.test.mjs and engine.test.mjs (a completed run's tokens)
decision: keep
decision; 2 duplicate cases removed (#81, below)
decision, extended (#3707)
decision, extended (#4237)
