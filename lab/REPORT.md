# Tests and CI: what broke good pull requests, and what changed

Work of 2026-12-23, tracked in #4182. All times are UTC. "Before" is measured on runs up to 01:40 on 2026-12-23, from 2026-12-20 unless a row says otherwise, "after" on runs since the change named.

## In short

- A merge queue group takes **6.5 minutes** at the median, down from 12.2. A pull request's own checks take **12.4**, down from 22.4. A full run takes **22.9**, down from 33.7, and its slowest shard **17.2**, down from 25.7.
- Since 09:25, **1 of 44** queue groups failed, and the test that failed it is fixed. Before that, eight had failed since 03:00: five on one file's length and three on one new flaky test.
- **Full runs still turn red on real faults.** 12 of the 23 since 05:15 failed, about the rate of the days before; the last five are green. Each of those 12 held a test that failed on both tries, on something a merged change had broken or left out of date. This part is not solved; see "What still fails".

## The causes

Each row is one mechanism, with the failures it explains and what fixed it.

| Cause | What it explains | Fixed by |
|---|---|---|
| **One fault opened many tickets.** The full suite's tickets were split by test, so one hidden page head read as nine faults. | The 17 `layout-walk` tickets were 4 real faults: a hidden page head (9 tickets), "More" 32px high (3), "Leave a note" 36px (4), and a walk waiting for an accordion that no longer opened (1). | #4233: one cause, one ticket; the walk names the screen and the element in its first line |
| **A test judged the machine's clock.** It gave the product 60 to 300 ms of real time, or froze something a fixed time after asking. | 8 of the 18 queue groups that failed from 2026-12-15 to 01:40 on 2026-12-23: `pair-probes` 5, and `pair-gateway`, `engine-transport` and `ci-install-lane` one each. Also the 3 `pair-gateway` tickets. | #4189, #4287 |
| **A test looked once, or too late.** It measured a box while it moved, or looked for something already over. | Seven browser tests, two of them failing 6 of 8 and 4 of 8 under load, and two more found by repetition (7 of 24 each). | #4253, #4329 |
| **A new flaky node or component test merged after one run.** Browser specs were repeated ten times, these were not. | 3 queue groups in 20 minutes on 2026-12-23 (`numbers-tiles`). | #4416 repeats changed node and component tests under CI's load; #4446 corrects it. The test itself was fixed by another session in #4342 |
| **Two good pull requests filled one file.** A chat file may have 600 lines, and `lib/engine/handle.mjs` stood at 597. | 5 queue groups between 06:16 and 06:35. | #4352 splits the file. The next one, `transcript.tsx` at 598, is filed in #4324 |
| **A provider around the page drew it twice**, so a test found two of everything. | 5 tickets and at least 6 flakes. | The product was fixed earlier by other sessions (#3968, #4028). #4258 now holds every provider to it |
| **The fake Engine marked a chat as new when a page opened it.** | `conversation-inbox`: 5 of 12 under load, and once in CI. 52 spec files put chats there. | #4327 |
| **The layout walk measured before the page had finished reading**, so a real fault was met only on a slow machine. | An Agent's eight thinking levels, 37px wide on a phone, red now and then. | #4429 fixes the walk and the control |
| **A change ran none of the specs that check it.** A chat's own files ran none of its 37 specs. | Of 39 times a spec file turned red on `main` since 2026-12-19, the pull request would have run it in 17. Now 23. At least 8 of the 39 were flakes. | #4335 |
| **The repository's own bookkeeping** (a test's row, an unused export, a baseline). | 8 of 23 red pull request runs on 2026-12-23, and about 20 branches in the ten days before. | #4311: `./ci.sh tree` checks them in about a minute, and a red node test is named on the pull request |
| **A reply reached the page before the news that it had ended.** `/retry` typed then was told "stop it first" with nothing to stop. A person meets it too. | `conversation-session-commands`: six failures in three days, one of them in the disorder run. With the order forced, 16 of 16 failed before and 0 of 16 after. | #4448 fixes the page |
| **A test's limit was on the machine's speed, or on the wrong font.** | One test each. | #4430, #4447 |

Four of the 18 earlier queue failures were a fixed calendar date in a Plan board test, fixed before this work. The other six were two component tests, a database failure and three pairs of changes that did not fit together.

### What made runs long

- `node` tests held the queue's longest job: they have three runners of their own (#4213).
- One browser shard held all the long role checks: long files are split between shards by measured time (#4223).
- Ten shards waited for an image they never load: it is built beside them (#4267).
- A pull request's browser specs ran one after another on one runner: they are shared between up to five (#4259).

No test was dropped, skipped or given a retry, and no limit was raised. The ruleset and the required check are unchanged. Two things to judge for yourself: a few upper bounds on real time were removed where another test proves the same on a clock of its own or the failure's own message says it (#4189, #4287, #4329 name each), and the walk by the Tab key counts its 15 seconds from the last progress and not from the start (#4430).

## Before and after

| | Before | After |
|---|---|---|
| Queue group, median (longest) | 12.2 min (15.2) | 6.5 min (7.5) |
| Queue groups that failed | 9 of 103 on 2026-12-22 and 23 | 9 of 161 since 03:00; 1 of 44 since 09:25 |
| Pull request checks, median (90th percentile) | 22.4 min (31) | 12.4 min (17) |
| Full run, median | 33.7 min | 22.9 min |
| Slowest shard, median | 25.7 min | 17.2 min |
| Full runs that failed | 55 of 108 from 2026-12-20 to 22 | 12 of 23 since 05:15; 4 of 14 since 09:00 |

The "after" rows for full runs start at 05:15, once the shard and image changes were both in. The longest full run since, 35.4 minutes, was a hung role check, since fixed (#4284).

## What still fails

**Real faults that land on `main`.** The five kinds behind the red runs since 06:30: the chat archive after a change to how the lists are read, "Send again" on a lost message, two refusals reworded by a sign-in change, a team chat's failed first read, and the Plan board's socket after a Role change. A sign-in change touches everything, and no choice of specs by file name finds that. This is what ADR 0055 accepts: the full suite runs after the merge.

**`conversations`, "Loading the chat" shown where nothing should be.** Two nights of the disorder run, one seed in five each time, and one full run. 0 of 63 here. I do not know why.

**`face-frames` and `chat-steps`.** They allow no long task and one second to open a chat, and now and then the measure comes in just over. #4256 is another session's work on the first.

**A box measured while its element is replaced.** Playwright finds an element in one step and measures it in another, and about 150 lines in the browser specs do that. One test failed on it under load (#4329), and a new one did at 13:59; that one is filed in #4422. The others have not failed.

**`member-load`, "a deliberately delayed or missing event…"** passed only on its retry at 12:15 and at 13:58 today, and in no earlier run I read. Both times it is the same line: with a chat's messages held back 1.5 s, one Turn's start is never seen. That looks like a change merged around noon. I did not trace which.

**A chat of 2,000 messages** took up to five minutes to scroll back through in its test, and an earlier fix had raised the limit. The page redrew every message for each page read. I filed it as #4308 and the chat session fixed it in #4336.

The whole browser suite was run once here on a machine at seven times its load with no retry: of 1,583 tests, two failed on faults already fixed on `main`, one on the thinking levels, and two on the machine's speed. All 217 component files were run as ten copies side by side: two failed now and then, and both are dealt with (#4446, #4447).

## Questions for Omar

1. **Should a change to sign-in, sessions or roles run the whole suite before it merges?** Those are the ones that turn `main` red whatever specs are chosen. It would cost such a pull request about 23 minutes. Today only the session itself can decide to ask for it.
2. **Should the 600-line rule stop a pull request in the merge queue?** It throws out a good change because of another one. It could fail only the pull request that takes the file past the limit. I left the rule as it is and split the file.
3. **ADR numbers collide the same way**: two pull requests each take the next number. Migrations are named after their ticket and never collide. May ADRs be named so too?
4. **May component tests wait longer than one second?** That is the tool's own default, used 1,657 times, and nobody chose it; browser tests wait ten. It failed a good pull request today (#4444), and #4422 asks to lengthen that one test's wait. One setting would cover them all. You asked for no limit to be raised, so I left it.
