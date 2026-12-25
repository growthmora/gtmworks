file: `plugin-asked-calls.test.mjs`
promise: gtmworks's plugin holds the whole call a Permission request asks about, its secrets hidden, for as long as the request is open and in memory only; a call whose arguments were changed after it, one nobody is asked about and one already answered are not held (#5144).
runtime: 0.5 s
also guarded by: docs/engine-probes/asked-calls/run.sh (the pinned Engine's own hooks, rule and redaction, in both of its processes)
decision: new (#5144)
