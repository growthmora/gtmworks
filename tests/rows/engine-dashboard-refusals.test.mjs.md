file: `engine-dashboard-refusals.test.mjs`
promise: The Owner's dashboard refuses gtmworks's batch of the Engine's read routes as it refuses showing a key, however the path is written (a query, a trailing or doubled slash, a dot segment, an escaped letter, upper case), because the batch can reveal a provider's key (#2499).
runtime: 0.1 s
also guarded by: engine-dashboard-refusals.spec.ts (the gate itself, on the fake Engine)
decision: new (#2499)
