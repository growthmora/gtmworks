file: `server-time.ts`
promise: browser helper: move the lane's web server clock on past a rule timed by `Date.now()` (a read fresh for 15 seconds, a membership asked again every two), and wait until each named loop of the worker ended two passes, never wait real time for either (#2753)
promise; a move is carried to this worker's fake Engine's clock (`laneClock`, #3153)
runtime: —
also guarded by: `test-hooks.test.mjs`
decision: helper
decision, new (#2753)
decision, extended (#3153)
