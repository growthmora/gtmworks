# Flaky tests fixed at their source: "several reads" and "test wait"

Work begun on 2026-12-24 for #4455 and #4772. All times are UTC. This is the first version: the measuring is done, the building has begun.

## In short, so far

- In the last ten days **88 browser tests passed only on their retry, 157 times**. 36 of the 88 have no fix on `main`.
- **14 of 716 queue groups** since 2026-12-20 failed on a flaky test (27 failed in all). None of the 14 was a browser test: the queue runs almost none.
- **"Several reads" had one right way, and only four files used it.** `lib/read-order.ts` has numbered reads since #2754, but every other screen kept a counter or a flag of its own, or nothing. A new check finds 95 such reads in the app's own files and the Plan board's page after the first screens were moved.
- **"Test wait" is more than one shape.** See below.

## The shapes, from the evidence

Causes were read from each fix, or from the test and the code where there is none. 36 of the 88 are a best reading and not proved.

| Cause | Tests | Recordings | Not fixed yet |
|---|---|---|---|
| The test looked once, or before the event it depends on | 14 | 24 | 8 |
| The test measured something that moved or was replaced | 10 | 21 | 4 |
| The product drew or timed something wrong, nothing to do with reads | 15 | 19 | 4 |
| Two reads of one screen's state, the older drawn last | 9 | 15 | 5 |
| Live news against a read | 3 | 7 | 1 |
| The test acted before the control was ready | 9 | 16 | 3 |
| A limit on the machine's speed | 8 | 20 | 2 |
| Data another test left | 3 | 12 | 0 |
| Other, or not known | 17 | 23 | 9 |

## Before

| | Count |
|---|---|
| Queue groups, 2026-12-20 00:00 to 2026-12-24 12:10 | 716, of which 27 failed, 14 on a flaky test |
| Browser tests that passed only on a retry, since 2026-12-14 | 88 tests, 157 times, in 119 runs |

"After" will be read over the same number of runs.
