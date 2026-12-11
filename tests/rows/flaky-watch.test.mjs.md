file: `flaky-watch.test.mjs`
promise: A flaky issue a person closed as completed is reopened for a 7-day watch (#2544): the workflow's own condition, evaluated on real payloads, runs it for that close and skips a close as a duplicate or as not planned, an issue with no flaky label and the 7-day sweep's own close by github-actions[bot]; its one step, run with a recording `gh`, reopens the issue with needs-info and without ready-for-agent, ready-for-human and needs-triage, keeps every other label, adds one comment naming who closed it and when, and makes no read; the workflow asks for the issues permission alone.
runtime: 0.3 s
also guarded by: —
decision: new (#2544)
