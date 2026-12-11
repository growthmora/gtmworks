file: `flaky-watch.test.mjs`
promise: A flaky issue a person closed as completed is reopened for a 7-day watch (#2544): the workflow's own condition, evaluated on hand-built payloads, runs it for that close.
promise: The condition skips a close as a duplicate or as not planned, an issue with no flaky label, and the 7-day sweep's own close by github-actions[bot] (#2544).
promise: The step, run with a recording `gh`, reopens the issue with needs-info and without ready-for-agent, ready-for-human, needs-triage and every priority label (the comment names the priority it removed), keeps every other label once, and adds one comment naming who closed it and when, with no read (#2544).
promise: The workflow asks for the issues permission alone, on `issues: closed`, in one step with no checkout (#2544).
runtime: 0.2 s
also guarded by: —
decision: new (#2544)
