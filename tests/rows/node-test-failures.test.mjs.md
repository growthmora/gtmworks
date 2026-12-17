file: `node-test-failures.test.mjs`
promise: The node tests' failure reporter (`scripts/node-test-failures.mjs`) writes one JSON line for each test that failed of its own, with its file, line, the tests it sits in and its first error line without colour codes, none for a parent failed only by its subtest, a test its failed suite cancelled (a `before` hook that threw; the suite's own line names the hook's error) or a pass, while the spec reporter still prints the run (#3633).
runtime: 0.3 s
also guarded by: —
decision: new (#3633)
