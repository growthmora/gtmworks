file: `until.mjs`
promise: helper: the one wait of the node tests: `until(check, what)` waits for the state a test needs, gives it back, and fails by its name when it never comes; `fixed-waits.test.mjs` refuses a wait that gives up after a count of pauses (#4772, #4857)
runtime: —
also guarded by: fixed-waits.test.mjs
decision: helper
decision, new (#4772)
