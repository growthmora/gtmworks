file: `member-load.test.mjs`
promise: The member-load report's rules, with numbers worked by hand: each stage's nearest-rank p50 and p95 over its measured samples, judged against the ticket's targets (1 s for first byte, messages and Agent details, 200 ms for the own message's draw, 1 s for the reply's draw after the Turn's end) (#3080)
promise, the Turn's start, the model's time and the wait from opening until Send can be pressed reported, never judged (#3080)
promise, nothing measured reported as unavailable and never 0, a stage with no target included, which stops no level (#3080)
promise, a failed or timed-out sample failing its stage, a missing Turn start too (#3080)
promise, the held-back recovery read listed apart (#3080)
promise, the highest level that passed with every level below it and the first target unmet, a level with fewer samples than asked, a stop or lost work not passing (#3080)
promise, two runs compared stage by stage and the report written in Markdown (#3080)
promise, the ramp starting with one Member and bounded (#3080)
promise, the hard stop on errors, load (past the run's chosen limit, twice the cores when none), memory and time (#3080)
promise, and lost, duplicated, misrouted and disordered work found from what each page drew (#3080).
runtime: 1 s
also guarded by: member-load.spec.ts (the workload in the browser)
decision: new (#3080)
