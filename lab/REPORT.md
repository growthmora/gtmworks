# Flaky tests fixed at their source: "several reads" and "test wait"

For #4455 and #4772 (spec #2749). All times are UTC. Last written 2026-12-25.

## In short

- **"Several reads" is closed at its source.** Every read that a screen draws goes through one order, `lib/read-order.ts`. `./ci.sh tree` names the file and line of one that does not. The list of old reads still waiting went from 95 to none.
- **It had more forms, and all were real faults a person could meet:** an answer that is true of only a part (#5007), and a change's own answer lost to another answer (#5055).
- **A third form turned up on 2026-12-25:** what a person has open is tied to a message's number, and a read gives the message a new one (#5088).
- **"Test wait" was eight shapes, not one.** Six have a shared fix that every test gets without asking, or a check that refuses a new case. The table says which.
- **Two failures that a retry hid were faults of the product.** The newest: marking notifications read could fail when an email went out at the same moment (#5073).
- **An ordinary run hardly sees the order of reads.** With the order taken out of the app on purpose, 93 of 93 tests on six screens still passed. Under a disorder seed `team-chat.spec.ts` failed 4 times in five repeats; with the order put back, 155 of 155 passed.

## The shapes, and what became of each

| Shape | What went wrong | The fix at the source | What stops a new one |
|---|---|---|---|
| Several reads | An older answer landed last and was drawn | One order for every screen: #4886, #4920, #4923, #4963, #4964, #4965 | `scripts/ordered-reads.mjs` in `./ci.sh tree` |
| Several reads, an answer about a part | Settings › Apps read "connected" while one Agent's test was not done, and asked no more | The page asks while any Agent of the App is checking: #5007 | No check can see it: the read is in order, its answer is incomplete. Component and server tests hold it |
| Several reads, a change's own answer lost | A read that landed during a save made the page drop the save's answer, so "unsaved changes" stayed for good | A read no longer cancels a save, and a save drops the reads asked before it: #5055 | The disorder runs, which found it. The source check sees reads, not saves |
| Several reads, what is open closed by a read | Regenerate writes a message on a new row. An editor opened before the page read it was closed, its words lost | The editor follows the message to its new number, and waits for the Regenerate: #5088 | The disorder runs, which found it, and a component test that lands the read in between |
| A measure in motion | A box was read while its element slid or was replaced | Every measure waits until the element is at rest: #4981 | Built into every browser test |
| A press at an old place | A test measured a card, the board drew itself anew, the press landed beside it | The press goes to what was measured, where it stands now: #4993 | Built into every browser test |
| A press at a place out of sight | The measured card had been cut off by its column, so the press landed on what covered it | The press first scrolls to what was measured: #5046 | Built into every browser test |
| One look | A test read the page or the database once, before what it expected was there | Such reads now ask until it is there: #5001 | `scripts/fixed-waits.mjs` names file and line |
| A lock held by the clock | A row was held for 3 seconds; on a slow machine it was let go before the test looked | Held until the other side is seen waiting: #4980 | `scripts/fixed-waits.mjs` refuses `pg_sleep` |
| A failure nobody read | Some 300 calls that set a test up never read their answer, so a server's fault showed lines later as a wrong number | A call the server fails to answer fails the test there: branch `claude/flaky-4772-said-failures`, not merged yet | Built into every browser test |
| A next step before the last one was heard | A test waited for the address, not for the page, and its next step overtook the page's request | Fixed where it showed: #5046, #5073, #5089 | No check: the source does not say which signal is the last one |
| A limit on the machine's speed | An ordinary slow moment broke a promise in seconds | See "The named leads" | No check: a limit is a promise of the product |

One more cause was found that is neither shape: a test looked for a process id's digits, `4242`, anywhere in an answer, and found them in the time `1798164242` (#5071).

The nightly disorder run now also delays and turns round what the page hears from gtmworks's own API, on the Team chat, the Kanban board, the lists, Numbers, Settings and an Agent's parts (#4994).

## The named leads

| Lead | What the evidence says | What was done |
|---|---|---|
| `chat-steps`, limit 1,000 ms | 40 CI runs since its fix (#4156): 120 to 518 ms, no retry | Nothing more to fix |
| `face-frames`, limit 50 frames a second | 202 pairs of windows in those 40 runs: never under 54.9, no retry | Nothing more to fix |
| `member-load`, "a delayed or missing event" | The fake Engine ended its Turn on a clock; fixed in #4702 | Nothing more to fix |
| `conversations`, "Loading the chat" where nothing should be | 6 of 6 passed beside 12 busy loops on 4 cores | Not reproduced, so not changed. The test asks that nothing is still loading after 0.4 seconds, so a machine slow enough can fail it |

## Past faults put back, one at a time

| The fault put back | Caught by | Result |
|---|---|---|
| The Team chat's first read, as it was before #4920 | `./ci.sh tree` (`ordered-reads`) | Named: `team-chat-not-read.tsx:25`, "ask it through the screen's order" |
| One look at a link, as it was before #5001 | `./ci.sh tree` (`fixed-waits`) | Named: `agent-copy.spec.ts:92` and `:93`, with what to use instead |
| A row held for 3 seconds, as it was before #4980 | `./ci.sh tree` (`fixed-waits`) | Named: `plan-board-ai-acts.spec.ts:253`, `:255`, `:287`, `:289`, with `laneHeld` or `laneWaits` instead |
| The order of reads taken out of the app | The disorder run, seed `s1` | `team-chat.spec.ts:989` failed 4 times in five repeats of the file; 155 of 155 with the order back |
| The old press at a measured place | The disorder run, seed `s1` | `kanban-card-edit.spec.ts:336` carried the neighbouring card, 1 of 5 |

## The disorder run on five seeds, twice

First run (51674449482): two seeds green, 666 passed each, and six failures in the other three.

| Test | What it was | What became of it |
|---|---|---|
| `settings-apps.spec.ts:437` | The product: an Agent stayed on "Checking…" | Fixed, #5007 |
| `kanban-card-edit.spec.ts:278` | The test: a press at an old place | Fixed, #4993 |
| `settings-apps.spec.ts:515` | The test: one look | Fixed, #5001 |
| `agent-screen.spec.ts:466` | The test: it counted before the test before it was done | Fixed, #4994 |
| `board-live.spec.ts:55` | A promise in seconds, which delayed answers cannot keep | Left out of the disorder run, with the reason beside the list |
| `team-chat.spec.ts:212` | "Stopped by" never drawn on one page | **Not explained.** Never again in some fifty local runs. A write that gave up in silence now says so in the server's log (#4994), and a page that stopped reading for good after one unanswered read is fixed (#5025) |

Second run (51690305663): one seed green. `kanban-card-edit.spec.ts:336` failed on two seeds (the test: a press out of sight, #5046) and `agent-groups.spec.ts:134` on two (the product: a save's answer lost, #5055).

Third run (51711131979), with those fixes in: two seeds green, and one failure in each of the other three.

| Test | What it was | What became of it |
|---|---|---|
| `conversation-rerun.spec.ts:238` | The product: Edit, opened just after Regenerate, closed and lost the words typed in it as the next read landed | #5088 |
| `conversation-list.spec.ts:196` | The test: it waited for one Conversation to leave, which can go early on its own | #5089 |
| `kanban-bulk.spec.ts:243` | Neither: several hundred calls to the Engine in one test, whose delays add up past its minute in any order (5.5 s with no seed, 41 s here) | That one test is left out of the disorder run, with the reason beside the list (#4994) |

Also found on the way: a second Shift+Arrow lost on the Kanban board (#4979, fixed in #5000).

## Numbers

| | Before | After |
|---|---|---|
| Queue groups that failed on a flaky test | 14 of 716 (27 failed in all), 2026-12-20 00:00 to 2026-12-24 12:10 | Counted once as many groups have run |
| Browser tests that passed only on a retry | 88 tests, 157 times, in 119 runs since 2026-12-14 | So far: 2 tests, once each, in 1 of 14 runs from 2026-12-24 19:20 to 2026-12-25 01:25, while the fixes were still landing. Both are explained and fixed in #5073. A run of 2026-12-25 02:24 had one more, `role-check.spec.ts`, its third since 2026-12-23: #5089 |

By repetition, on one machine:

| What | Before | After |
|---|---|---|
| Measures and presses, seed `s1` | 3 of 60, 1 of 28, 0 of 72 and 3 of 108 failed | 0 of 108 |
| The Kanban card specs, seed `s1` | 1 of 5, 2 of 5 and 2 of 6 repeats of the file failed | 0 of 240 tests |
| `agent-groups`, seed `20261225-4`, 8 repeats | 1 failed and 1 not run, of 32 | 0 of 32 |
| The 26 specs that looked once | failed now and then in CI only | 214 passed |
| The held locks | 0 of 15 failed under 16 busy loops: **not reproduced here**, seen in CI run 51640275327 | 0 of 15 |
| Writers of many notifications, held at the oldest | 5 of 5 also held a newer one | 0 of 5; the three specs 88 of 88 under 12 busy loops |

## What is left, with its reason

- **28 reads outside the order.** Each is named in `scripts/ordered-reads.mjs` with why no screen draws its answer: a file that is saved, a question whether the server is there, a live stream with an order of its own.
- **12 measures made inside the page.** The wait for rest does not reach them, and none reads a moving place: they read fonts, colours or load times, record every frame on purpose, or count rows once the list is there. They are in `app`, `contrast`, `conversation-turn-layout`, `design-components`, `dictation`, `navigation`, `navigation-measure`, `sidebar-room` and `settings-engine-fanout`.
- **One look at the fake Engine's own memory, or at what a route writes after it has answered.** No check can tell such a look from a fair one: it reads a plain variable.
- **The server's clock is left ahead between spec files.** It was tried as a cause (49 of 49 passed with it 5 minutes ahead) and is not one so far.
- **#4887 and #4857,** a flaky component test and a flaky node test, are one test each and have issues of their own.

## Mistakes of this work that the runs caught

- The wait for rest first broke under a test's fake clock, and in a window whose set-up ran twice. Both were found by the whole suite and fixed before the merge.
- `main` was red on `sidebar-room` for about an hour on 2026-12-24. It was a real fault of another change (#5005, fixed in #5008), not a flaky test.

## Questions for the owner

None that stop the work.
