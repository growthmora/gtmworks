# Flaky tests fixed at their source: "several reads" and "test wait"

For #4455 and #4772 (spec #2749). All times are UTC. Last written 2026-12-28.

## In short

- **"Several reads" is closed at its source.** Every read that a screen draws goes through one order, `lib/read-order.ts`. `./ci.sh tree` names the file and line of one that does not. The list of old reads still waiting went from 95 to none.
- **It had more forms, and each was a real fault that a person could meet.** The table below lists eleven, all fixed.
- **"Test wait" was a dozen shapes, not one.** Most have a shared fix that every test gets without asking, or a check that refuses a new case. The table says which.
- **Failures that a retry hid were often faults of the product.** Under the disorder of answers, 11 of the 25 failing tests were: a steer refused before the Agent had begun (#5112), words that waited behind the question they answered (#5114), and others in the tables below.
- **Two faults were in this work's own waits.** One made some tests slower until they ran out of time (#5120). Both are fixed.
- **An ordinary run hardly sees the order of reads.** With the order taken out of the app on purpose, 93 of 93 tests on six screens still passed. Under a disorder seed `team-chat.spec.ts` failed 4 times in five repeats; with the order put back, 155 of 155 passed.

## The shapes, and what became of each

| Shape | What went wrong | The fix at the source | What stops a new one |
|---|---|---|---|
| Several reads | An older answer landed last and was drawn | One order for every screen: #4886, #4920, #4923, #4963, #4964, #4965 | `scripts/ordered-reads.mjs` in `./ci.sh tree` |
| Several reads, an answer about a part | Settings › Apps read "connected" while one Agent's test was not done, and asked no more | The page asks while any Agent of the App is checking: #5007 | No check can see it: the read is in order, its answer is incomplete. Component and server tests hold it |
| Several reads, a change's own answer lost | A read that landed during a save made the page drop the save's answer, so "unsaved changes" stayed for good | A read no longer cancels a save, and a save drops the reads asked before it: #5055 | The disorder runs, which found it. The source check sees reads, not saves |
| Several reads, what is open closed by a read | Regenerate writes a message on a new row. An editor opened before the page read it was closed, its words lost | The editor follows the message to its new number, and waits for the Regenerate: #5088 | The disorder runs, which found it, and a component test that lands the read in between |
| Several reads, a read that comes late | A message just sent showed "Member" for its writer, and `@` offered no Agent, until a read landed | Both use what the page already knows: #5103 | The disorder runs, which found it |
| Several reads, a redraw takes the focus | A card's redraw put the focus back on the card, out of the popover a person was typing in | The redraw leaves the focus inside a popover: #5107 | The disorder runs, and a test |
| Several reads, two answers to "is a reply open?" | One part of the server had heard a Turn begin, another had not, so a steer was refused as ended | The steer waits for its Turn to begin: #5112 | The disorder runs, and a server test |
| Several reads, a box one frame behind its card | Words sent at the moment a question appeared went to the queue, behind the Turn that waited for them | The box is handed the new state in the same drawing: #5114 | The disorder runs, and a browser test |
| Several reads, a save beside the page's own | A star or a watch was saved where the board's reads could not see it, so an earlier read took it back | It is saved the way every other change of the board is: #5123 | `scripts/ordered-reads.mjs` names such a save |
| Several reads, a form drawn anew | A board drawn again built the open Move, Copy or limit form anew, and what was chosen in it was lost | The form stays the same element, and takes the lists of now: #5126 | No check: no one file says whether a part drawn anew holds an unsaved choice. A test fills each form |
| Several reads, an order told by the clock | Whether an App's test began after a write was told by the millisecond, so a test begun in the write's own millisecond was dropped and its answer lost | It is told by which test it is, not by when: #5135 | No check. All 6,295 node tests ran once on a clock that moves only every 20 ms: see the numbers |
| A measure in motion | A box was read while its element slid or was replaced | Every measure waits until the element is at rest: #4981 | Built into every browser test |
| A press at an old place | A test measured a card, the board drew itself anew, the press landed beside it | The press goes to what was measured, where it stands now: #4993 | Built into every browser test |
| A press at a place out of sight | The measured card had been cut off by its column, so the press landed on what covered it | The press first scrolls to what was measured: #5046 | Built into every browser test |
| A measure of what has gone | An element was drawn anew between its rest and the read, and an element off the page is 0 wide | It is found and measured again: #5118 | Built into every browser test |
| One look | A test read the page or the database once, before what it expected was there | Such reads now ask until it is there: #5001 | `scripts/fixed-waits.mjs` names file and line |
| A lock held by the clock | A row was held for 3 seconds; on a slow machine it was let go before the test looked | Held until the other side is seen waiting: #4980 | `scripts/fixed-waits.mjs` refuses `pg_sleep` |
| A failure nobody read | Some 300 calls that set a test up never read their answer, so a server's fault showed lines later as a wrong number | A call the server fails to answer fails the test there: #5100 | Built into every browser test |
| A next step before the last one was heard | A test waited for the address, not for the page, and its next step overtook the page's request | Fixed where it showed: #5046, #5073, #5089 | No check: the source does not say which signal is the last one |
| An act made again until it takes | Some forty tests pressed again until it worked, which hides a lost press or undoes the first | Each acts once and waits for what it does: #5093 | `scripts/fixed-waits.mjs` names file and line |
| A count of pauses, in the node tests | A test gave up after 200 pauses of 5 ms and went on without what it waited for (#4857) | One wait, `tests/until.mjs`, for all fifteen: #5119 | `scripts/fixed-waits.mjs` names file and line |
| One pause that stands for a wait, in the node tests | `sleep(50)`, then what those 50 ms were for | Four found and fixed: #5119 | No check of the source can tell it from a pause that looks for nothing. `scripts/cut-pauses.mjs` tells them apart by a run |
| Held, before it is | A test took a Turn as held once its session was there, or changed a Task and told nobody | #5115 | No check. Two whole runs of the specs that hold a Turn found no other |
| A wait that never hears its end | A read of the database waits for the page's writes. The browser never says that a request ended when the page read only its status, so each read took 2 more seconds: 59 times in one file | A write is over once its answer has come: #5120 | Two tests of the wait itself |
| A glance that waits | `textContent().catch(() => null)` was meant as "the words, or nothing", and waited for the element instead. In `update-ready` it stopped the test from moving the page's clock, so it sat out a real minute of its two | Such a glance uses `count()` or `allTextContents()`: #5133 | `scripts/fixed-waits.mjs` names file and line; it found four |
| Gone before it came | A check that something is not there passes at once, so one made before the page drew it says nothing | It looks after what comes later: #5133, #5140 | No check of the source: the same line is right after an act and wrong before a read. One run of the whole suite looked again at every absence: see the numbers |
| A failure that names the wrong fault | A region that read until the time was up was reported as one that never says it reads | The failure asks what the region says now: #5151 | A test of the wait itself |
| A page left early | A test saw the server take its act and left the page before the page had its answer | Leaving a page waits for the writes sent on it: #5128 | Built into every browser test |
| A part of a screen fetched at its first opening | A component test's one-second wait also timed the download of the part (#4793, fixed by #4799) | No other case: see the numbers | Not built. Loading every part before every file would cost all 273 files for a shape that no other test has |
| A command line for each query | Twelve specs started a program for each query, 3 to 6 seconds on a busy runner. In nine of them the fake Engine could not answer meanwhile | #5122 | `tests/blocking-calls.json`, a list that can only shrink: from 11 files to 3 |
| A limit on the machine's speed | An ordinary slow moment broke a promise in seconds | See "The named leads" | No check: a limit is a promise of the product |

One more cause was found that is neither shape: a test looked for a process id's digits, `4242`, anywhere in an answer, and found them in the time `1798164242` (#5071).

The nightly disorder run now also delays and turns round what the page hears from gtmworks's own API. Its five seeds go through every browser spec once a night, and the screens whose reads were put in order five times. A spec left out is named with its reason (#4994).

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

## The disorder run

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

Fourth run (51727647206): four seeds green. The fifth failed on `kanban-card.spec.ts:298` (the test: it changed a Task in the fake Engine and told nobody, #5115).

**Every other spec.** Some 215 more files were then run by hand under seed `s1`: 927 passed and 6 failed. A repeat of the specs that hold a Turn, under `s1` and `s2`, added two.

| Test | What it was | What became of it |
|---|---|---|
| `agent-made-page.spec.ts:121`, `plan-board-account-apps.spec.ts:130` | The product: a name, and the Agents under `@`, missing until a late read | #5103 |
| `plan-board-board.spec.ts:338` | The product: a redraw took the focus | #5107 |
| `outside-assistant-mcp.spec.ts:485`, `conversation-steer-turn.spec.ts:109` | The product: a steer refused before the Turn was heard to begin | #5112 |
| `conversation-socket.spec.ts:526` | The product: words queued behind the question they answered | #5114 |
| `lane-db.spec.ts:51` | The test: it timed the machine | #5115 |
| `skill-hub.spec.ts:49` | Neither: an install was still under way at the 5 seconds a local run allows. CI allows 10 | Left as it is |

Fifth run (51739443048), the first over every spec, some 890 tests a seed: four seeds green. The other failed on `plan-board-card-fronts.spec.ts:215` (the wait for rest: a measure of what had gone, #5118).

Sixth run (51754131146), over every spec: two seeds green, three red, each for a cause of its own.

| Seed | What failed | Cause | Became |
|---|---|---|---|
| 20261225-4 | `plan-board-board-menu.spec.ts:493`: a star pressed goes off again for good | The star and the watch were saved beside the board's writes, so a read asked before the press took them back | #5123, with a check that names such a save |
| 20261225-2 | `plan-board-list-menu.spec.ts:233`: Move list moves nothing | The open form was built anew when the board was drawn again, and forgot the place chosen | #5126 |
| 20261225-1 | `agent-archive.spec.ts:81`: a restored Conversation is not in the list | The test: it saw the Engine take the restore and left the page before the route had answered. 54 places are written that way | `page.goto`, `reload`, `goBack` and `goForward` wait for the writes sent: #5128 |

Seventh run (51776282698), over every spec: four seeds green. The fifth failed on `settings-apps.spec.ts:386` (the test: it counted every read of the Engine's settings, and the worker's own check of the AI accounts made one meanwhile). The same test needed a retry in a full run that day. It is #5136, taken by another session; the cause is written on it.

Also found on the way: a second Shift+Arrow lost on the Kanban board (#4979, fixed in #5000).

## Numbers

| | Before | After |
|---|---|---|
| Queue groups that failed on a flaky test | 14 of 716 (27 failed in all), 2026-12-20 00:00 to 2026-12-24 12:10 | 4 of 406 (20 failed in all), 2026-12-24 12:10 to 2026-12-28 04:55. **Not yet 716** |
| Full runs that needed a retry | 52 of 134, 2026-12-22 00:00 to 2026-12-24 19:00 | 27 of 134, 2026-12-24 19:00 to 2026-12-28 01:39 |
| Browser tests that passed only on a retry | 88 tests, 157 times, in 119 runs since 2026-12-14 | 25 tests, 40 times, in those 134 runs. In the 134 runs before: 50 tests, 75 times |

**Full runs: the comparison is complete**, 134 against 134. Those that needed a retry went from 39% to 20%, half as many. If nothing had changed, chance alone would give so few about 1 time in 1,600.

**Merge-queue groups: still short**, 406 of 716. The queue slowed to some 50 groups a day, so the rest are expected about 2027-01-03; the next recount is set for 2027-01-04. So far those that failed on a flaky test went from 2.0% to 1.0%. Chance alone would give so few about 1 time in 6, so this drop is **not shown**.

How it is counted: only runs that ended in success or failure, by the time they were created. Groups are the merge queue's CI runs. A full run "needed a retry" when the flaky test ledger (#2961) holds a recording of it. Counted again this way, the before side gives the same 27 failed groups and the same 52 of 134 full runs; its groups come to 712, not 716, and the difference of 4 is not explained.

- **The 20 failed groups.** Nine are the image's worker not starting within 90 seconds, and seven are this work's own new check while branches caught up with it. The other four failed by chance, none of them in a browser test:

| Group | What failed | Cause | Became |
|---|---|---|---|
| 51706173234 | A node test that looked for digits in an answer | The digits stood in a time | #5071, fixed |
| 51880632537 | `plugin-agent-plugins.test.mjs`, a plugin nobody proved in time | The product: a trial could get a second clock | #5255, fixed in #5260 |
| 52035458041 | The node tests of the install's throwaway machine: more than a dozen waits of 10 seconds ran out, and the job ran past its 20 minutes | **Not proved.** It looks like a slow runner | No ticket found |
| 52057055997 | `components/team-chat-mentions.test.tsx`, a command with a mention | The test: it counted the box asking what follows a command as a command run | #5379, fixed in #5383 |

- **The seven tests that needed a retry by 2026-12-25.** Four are explained and fixed: two Plan board specs in one run (#5073), `role-check.spec.ts` (#5089) and `invite-link.spec.ts:355`, twice (#5120). `settings-apps.spec.ts:386` is explained and fixed (#5136). `team-chat-answers.spec.ts:164` is explained since, in the next table. `role-check.spec.ts:530` is not: see "What is left".
- **The tests that needed a retry since then:**

| Test | Times | Cause | Became |
|---|---|---|---|
| `team-chat-answers.spec.ts:164` | 5, one of them on 2026-12-25 | The product: the chat moved between a finger's lift and the browser's click, so the tap landed on something else | #5157, then #5361 and #5359. None since |
| `whiteboards`, `whiteboards-work`, `whiteboards-tasks` | 2 each | The product: the tab strip watched its own width and raised a page error as a board's name was read | #5215, fixed in #5213. None since |
| `whiteboards-menu.spec.ts`, a finger's long press | 3 | The test: its finger lifted as it moved, a flick, and the browser gives no click for a tap during one | #5374, fixed in #5376. None since |
| `kanban-card.spec.ts`, `board-live.spec.ts` | 2 each | The test: it took an address the board writes itself for a reload. Shown for `kanban-card`; `board-live` had the same line and the same failure | #5278, fixed in #5281. None since |
| `addons.spec.ts`, removing it | 2 | The test: its words also matched a second element | #5274, fixed in #5286. None since |
| `role-check.spec.ts`, Contributor at 390 | 1 more | The test: it did not wait for the page of a link it tapped | #5261, fixed in #5267. None since |
| `ready-made-roles.spec.ts` | 1 | The product: an Agent removed while its chat was drawn gave an error page | #5232, fixed in #5238 |
| `team-chat.spec.ts`, a Member stops a Turn | 1 | The product asked for the stop's mark once and did not notice when that was lost. What lost it in CI is **not proved** | #5280, fixed in #5286 |
| `plan-board-home.spec.ts:188` | 1 | The test ran across midnight UTC (it failed at 00:00:21), and "Today" had become "Yesterday". Read from the times, not reproduced | In #5478 |
| `whiteboards-came-back.spec.ts:78` | 1 | The test: it looks for `9000` anywhere in the answers, and a random id held it (`05f58b9a-4426-4257-9000-…`). The same shape as #5071 | In #5478 |
| `plan-board-checklists.spec.ts`, `plan-board-reminders.spec.ts` | 1 each, in one shard | Sign-in was refused. For the first, the sign-in service had answered 504; why is **not proved** | No fix found |
| `team-chat-mentions.spec.ts:174`, by finger | 2 | **Not proved.** The bell never said "1 unread" within 20 seconds, both times. It did not fail in the local repeats | Open. In #5478 the test also checks that the mention was kept as new, so the next failure says whether the server or the bell was wrong |
| `skill-box.spec.ts:155`, `team-chat-administrator.spec.ts:86` | 1 each, in one shard | React error 418: the page the server drew and the one the browser drew had different words. The shard crossed midnight UTC between the two, as `plan-board-home` did in the same run. Read from the times, not reproduced | Open. It is neither of the two shapes |
| `conversation-send.spec.ts:126` | 1 | "new line" was typed and the box stayed empty | #5270, fixed. It merged right after the commit that failed |
| `sign-in-box.spec.ts:112` | 1 | The product, "several reads": who sent the message is recorded a moment after its Turn begins. The box for the code could come first, was told "not you", and never asked again | In #5478, with a component test that fails without the fix |
| `team-chat-shelf.spec.ts:153` | Run 52174646776 | The test: it looked for "no shelf" while the server still kept the old one for the next reader | In #5478 |
| `whiteboards-node.spec.ts:26`, 900 wide | Run 52213217396 | The test: it pressed a node while the map was still zooming. Read from the times, not reproduced: 20 of 20 passed under load with the old test too | In #5478 |

- **24 of the 134 full runs failed outright**, against 71 of 134 before. A run that failed and one that needed a retry are counted apart, so a flaky test that also failed its retry is only here. Three runs are in more than one row.

| Full runs | What failed | Cause | Became |
|---|---|---|---|
| 51678142602, 51681980365, 51687502304 | `sidebar-room.spec.ts:97` | The product: a taller line for names set the faces of a phone's menu at two heights. It failed every time | #5005, fixed in #5008 |
| 51778570743, 51781537051, 51785836040 | `conversation-seven-tasks.spec.ts:284` | The test: a Step now stays open on purpose (#5131), and it looked for one open panel. It failed every time | #5139, fixed in #5141 |
| 51687502304 | The install proof, `install-agents` | By chance: the proof counted only the log rows its own read wrote, and the worker's five-minute check had written them first. Read from the times and the code; no log line shows the worker's pass | #5019, fixed in #5026 |
| 51694927240 | The install proof, `install-agents-sandbox` | By chance: a short command over ssh did not come back in 15 seconds. **Not proved.** A real fault that gives this symptom was found and fixed, but nothing shows it is what happened here | #5037, #5063 |
| 51727415775 | The install proof, `install-agents` | By chance: a race in the pinned Hermes, whose background review is cancelled just as it ends, so the next tool is refused. Reproduced | #5105, kept out of the proof in #5108. The fault itself is still in Hermes |
| 51810474658, 51815267028 | `team-chat-search.spec.ts` | A change's own: the found word is now marked, and the test read the first piece of text only | #5198, fixed |
| 51866178470 | `channels-off.spec.ts` | A change's own: a second button matched | #5235, fixed in #5237 |
| 51923067098 | `settings-providers-reads.spec.ts`, `engine-unreachable.spec.ts` | The product: a refused connection was not recognised between two parts of the build | #5290, fixed |
| 51938197046 | `conversation-branch.spec.ts` | A change's own: a menu got a new item | #5303, fixed in #5305 |
| 52011879198, 52012612035, 52021992451, 52024336702 | Plan board specs: reminders, erase, email, and `addons.spec.ts` | A change's own: a file compiled for one spec was given to the next | #5341, fixed in #5345 |
| 52012612035, 52021992451 | `plan-board-phones.spec.ts` | The test: it depended on the day of the month | #5348, fixed in #5351 |
| 52103850341 | `team-chat.spec.ts`, an image is drawn | A change's own: a press now opens the viewer | #5398, fixed in #5399 |
| 52021992451 | `team-chat-answers.spec.ts:164` | By chance: the flaky test above, on its retry too | #5358, fixed in #5361 |
| 51853527506, 52114126873 | `components/work-list.test.tsx` | By chance: on a busy machine the list closed before the pointer reached it. The first fix (#5229) did not hold | #5405, fixed in #5408 |
| 51884829578 | The install proof, `install-updater` | By chance: it ran across 03:00, when the nightly backup is due | #5262, fixed in #5268 |
| 51888890947 | `conversation-socket.spec.ts:638` | By the order of the files: a spec before it had left the server's clock four minutes ahead | #5269, fixed in #5273 |
| 52188718859 | The install proof, `install-release-update` | By chance: the old release v0.3.0 met a deadlock in the database | #5445, fixed in #5450 |
| 52189681152 | The install proof, `install-company-agents` | By chance: GitHub shut the runner down | #5449 |

By repetition, on one machine:

| What | Before | After |
|---|---|---|
| Measures and presses, seed `s1` | 3 of 60, 1 of 28, 0 of 72 and 3 of 108 failed | 0 of 108 |
| The Kanban card specs, seed `s1` | 1 of 5, 2 of 5 and 2 of 6 repeats of the file failed | 0 of 240 tests |
| `agent-groups`, seed `20261225-4`, 8 repeats | 1 failed and 1 not run, of 32 | 0 of 32 |
| The 26 specs that looked once | failed now and then in CI only | 214 passed |
| The held locks | 0 of 15 failed under 16 busy loops: **not reproduced here**, seen in CI run 51640275327 | 0 of 15 |
| `invite-link.spec.ts`, one run of the file | 144 s, its longest test 54 s of its 60 | 22 s, that test 1.8 s |
| `role-check`, 16 repeats | 1 failed | 0 of 16 |
| The specs that acted until it took, beside 8 busy loops | not counted | 234 of 234 passed |
| `update-ready.spec.ts`, its four tests, 25 repeats beside 8 busy loops | not counted; "a failed update" took 60 s | 0 of 100 failed; that test takes 4 s |
| `agent-archive.spec.ts:81`, the fake Engine's answers held up to 1.5 s | 5 of 5 failed | 0 of 5 |
| The whole component suite, each part's first fetch held 2.5 s | 2,741 passed on `main`'s own set-up; one file did not load, as this machine's network changed under it | nothing to fix |
| Every absence in the whole browser suite, looked at again 0.8 s later (run 51779365897, branch `lab/absent-probe`, never to be merged) | 1 came back: `conversation-queue.spec.ts:327`. `settings-help.spec.ts:30` ran out of its time on the added pauses, so its last absences were not looked at | #5140: 68 of 68 |
| All 6,295 node tests on a clock that moves every 20 ms | 13 of 15 runs of the `company-apps` test failed on a coarse clock | 0 of 15 with #5135. In the whole run 3 others failed, on the probe itself and not on a fault: each puts its own clock in place, which the probe's clock ignored |
| The app tests of #4857, held back 1.5 s | 1 of 1 failed, with the issue's own words | passed |
| Eleven node test files, 5 runs each beside 12 busy loops | not counted | 55 of 55 |
| Writers of many notifications, held at the oldest | 5 of 5 also held a newer one | 0 of 5; the three specs 88 of 88 under 12 busy loops |

## What is left, with its reason

- **28 reads outside the order.** Each is named in `scripts/ordered-reads.mjs` with why no screen draws its answer: a file that is saved, a question whether the server is there, a live stream with an order of its own.
- **One look at the fake Engine's own memory, or at what a route writes after it has answered.** No check can tell such a look from a fair one: it reads a plain variable.
- **The server's clock is left ahead between spec files.** It was tried as a cause of `team-chat.spec.ts:212` (49 of 49 passed with it 5 minutes ahead) and was not one there. It has since been the cause of one failure, `conversation-socket.spec.ts:638` (#5269). That spec is fixed; the clock is still left ahead.
- **`agent-look.spec.ts:20` failed once here, and its cause is not proved.** The pencil was pressed and no window opened. It passed the 19 runs after that. The one way I found for that to happen, a failed read of the looks, was filed as #5127 and is fixed in #5130.
- **`role-check.spec.ts:530`, Viewer at 390, needed one retry (run 51775567884), and its cause is not proved.** The open card was not settled within 15 seconds. It passed 45 of 45 here, 25 of them beside 8 busy loops. The next failure will say whether the card was still reading (#5151).
- **`team-chat.spec.ts:212`** failed once in the first disorder run, as said above, and is not explained either.
- **Tests near their limit.** In a full run of 2026-12-25, 6 test runs of 1,891 took more than half of their time limit, with `invite-link` and `install-quiet` (both fixed) set aside. `update-ready` was a fault of the test (#5133: from 60 s to 4). `chat-tabs` and `plan-board-board` mostly wait for things the product does every few seconds, and `sidebar-waiting`, `layout-walk` and `plan-board-board-menu` hold no wasted wait. A very slow runner can still end one of these five.
- **A checkout that hangs** holds a CI job for its whole limit (#5113). It is a fault of the runner, not of a test, and has its own ticket.

## Mistakes of this work that the runs caught

- The wait for rest first broke under a test's fake clock, and in a window whose set-up ran twice. Both were found by the whole suite and fixed before the merge.
- `main` was red on `sidebar-room` for about an hour on 2026-12-24. It was a real fault of another change (#5005, fixed in #5008), not a flaky test.

## Questions for the owner

None that stop the work.
