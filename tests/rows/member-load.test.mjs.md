file: `member-load.test.mjs`
promise: The member-load report's rules (#3080), with numbers worked by hand: each stage's nearest-rank p50 and p95 over its measured samples, judged against the ticket's targets (1 s for first byte, messages and Agent details, 200 ms for the own message's draw, 1 s for the reply's draw after the Turn's end) with the Turn's start, the model's time and the wait from opening until Send can be pressed reported, never judged
promise, nothing measured reported as unavailable and never 0, a failed or timed-out sample failing its stage (a missing Turn start too), the held-back recovery read listed apart
promise, the highest level that passed with every level below it and the first target unmet, a level with fewer samples than asked, a stop or lost work not passing; two runs compared stage by stage and the report written in Markdown
promise, the ramp starting with one Member and bounded, the hard stop on errors, load (past the run's chosen limit, twice the cores when none), memory and time, and lost, duplicated, misrouted and disordered work found from what each page drew.
runtime: 1 s
also guarded by: member-load.spec.ts (the workload in the browser)
decision: new (#3080)

## Cases

| `member-load.test.mjs` "a stage reports its nearest-rank p50 and p95 over the samples measured, and passes under its target" | stays | New (#3080): the percentile and the verdict every report rests on. |
| `member-load.test.mjs` "a stage with nothing measured is unavailable, never zero, and a timed-out or failed sample fails it whatever its p95" | stays | New (#3080): missing data reported as unavailable, lost opens and Turns never hidden by a fast p95. |
| `member-load.test.mjs` "the Turn's start and the model's time are reported with no target and never judged" | stays | New (#3080): no provider target is invented. |
| `member-load.test.mjs` "the time from opening a Conversation until Send can be pressed is reported beside the Agent details, with no target" | stays | New (#3080): where a Member waits before they can send, shown without an invented target. |
| `member-load.test.mjs` "a Turn start that never came fails its stage though no target is set, and the delayed-read recovery samples are listed apart, not judged" | stays | New (#3080): a missing event fails its own measure; the recovery check is judged by what was drawn. |
| `member-load.test.mjs` "the run names the highest level that passed and the first target unmet, a level failing on its p95" | stays | New (#3080): the run's verdict. |
| `member-load.test.mjs` "a level with fewer measured samples than asked, a stop, or lost work does not pass, and says why" | stays | New (#3080): a level passes only on enough samples, with nothing stopped or lost. |
| `member-load.test.mjs` "each message and its reply drawn once, in order, only where its readers are, is no fault" | stays | New (#3080): the delivery check's clean case. |
| `member-load.test.mjs` "a message lost, drawn twice, shown to another Member or out of order is named with where it was seen" | stays | New (#3080): every delivery fault named with its viewer and Conversation. |
| `member-load.test.mjs` "the ramp starts with one Member, climbs, and is bounded by the Members the lane has" | stays | New (#3080): a bounded ramp. |
| `member-load.test.mjs` "the workload stops on errors past its allowance, a loaded host, low memory or a level running too long" | stays | New (#3080): the hard stop on errors or runaway load, its load limit chosen per run. |
| `member-load.test.mjs` "two runs compare stage by stage, a level or a number missing on one side shown as unavailable, never 0" | stays | New (#3080): the repeatable comparison after each change. |
| `member-load.test.mjs` "the written report shows each stage's numbers, a missing one as unavailable, and the run's verdict" | stays | New (#3080): the report's Markdown. |
