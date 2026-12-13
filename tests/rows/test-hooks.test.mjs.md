file: `test-hooks.test.mjs`
promise: The browser suite's server clock and worker pass lines (#2753, `lib/test-hooks.mjs`) are off unless `GTMWORKS_TEST_CLOCK` and `GTMWORKS_WORKER_PASSES` are true; a loopback POST moves the web server's `Date.now()` on by up to an hour and never back, while a move from elsewhere, a GET, a negative or a malformed one moves nothing; every other path is the app's
promise; a loopback GET tells how far ahead the clock runs, for a fake Engine on the lane to keep its time (#3153)
promise; the worker prints `worker pass: <name>` after each pass, failed or not, and no file but the browser suite's settings sets either variable, so an install keeps the machine's clock
runtime: 0.1 s
also guarded by: `fixed-waits.test.mjs` (the tests that use them wait no fixed time)
decision: new (#2753)
decision, extended (#3153)
