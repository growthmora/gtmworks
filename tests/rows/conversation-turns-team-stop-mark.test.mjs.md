file: `conversation-turns-team-stop-mark.test.mjs`
promise: A Team chat's stop mark lost on its way, its row read late, is asked for again while no later Turn began, and never once one did, so a later Member's Turn is never marked stopped (#5280).
runtime: 2 s
also guarded by: conversation-turns-stop.test.mjs (the ask made again, and its limit)
decision: new (#5280)
