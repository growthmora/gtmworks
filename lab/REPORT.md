# Making gtmworks feel instant: report

24 December 2026. Every pull request of this work is listed on #4510.

Everything here was measured on one machine with test data: one Company of 18 Agents, 60 Conversations (one of 2,000 messages) and 17 Routines. I could not reach the live install; its figures below are the ones Hermes read.

## Where it stands

On the live install, Hermes read most pages two to seven times faster than on 23 December (Numbers 8.1 → 1.2 s, Apps 4.8 → 1.0, Settings › About 6.0 → 0.8, Models 7.0 → 2.7, the long chat 3.3 → 1.2). Team chat gained less (1.8 and 3.4 → 1.6). That was before the last five changes: the first opening after an update, the Models screen's image row, the board reads, what each press restyles, and the sidebar's question to the Engine.

| Aim | Met? |
|---|---|
| A press shows content within 100 ms, complete within 1 s | Nearly. First content 26 to 165 ms for most pages, 200 to 360 for Apps and a chat opened for the first time. Complete within 1 s, except a chat the first time (1.3 s, with the details panel that was added meanwhile) |
| No screen that was open before shows a placeholder again | Yes for the pages and Settings parts measured |
| A fresh page settled within 1.5 s | 8 of 11 here. Not Team chat (1.2 and 1.7 s in two readings), the long chat (1.4 and 2.0) or Models (2.2 and 2.5) |
| Half the requests, none twice | To the API, half or fewer on 9 of 11 pages; Team chat and Models a third fewer. All requests together fell less, as most are pictures and scripts. Not quite none twice: a press to the Inbox asks the Plan board for unread mentions three times, and a press to Models asks for the Mixture of Agents twice. Each is short and holds nothing back |
| A message reaches the Engine in under 300 ms (p50), 1 s (p95) | Yes here: 69 to 235 ms median by case with everything slowed, 315 at worst. It needs reading on the live install |
| No Settings section blocks the browser over 200 ms | Yes: 54 ms or less here; up to 0.7 s on a phone slowed four times |

## Before and after

The Engine held to half a processor, the web server to 0.6, the database's services to one each. "Before" is `f5ce81d` with the Engine and database of that day; "after" is `main` with #4770 and #4773. Desktop, nothing cached, median of three.

### A page opened fresh

| Page | First byte (ms) | Content drawn | Settled | Requests | To the API | Scripts (KB) | Fonts | HTML | Elements |
|---|---|---|---|---|---|---|---|---|---|
| Team chat | 214 → 282 | 460 → 484 | 2,316 → 1,704 | 68 → 67 | 16 → 11 | 609 → 599 | 377 → 153 | 27 → 29 | 2,215 → 1,908 |
| Chat of 2,000 messages | 107 → 166 | 416 → 464 | 2,883 → 2,048 | 86 → 70 | 28 → 12 | 699 → 622 | 344 → 120 | 32 → 30 | 4,199 → 3,714 |
| Agents | 104 → 71 | 304 → 272 | 2,194 → 625 | 67 → 57 | 12 → 4 | 560 → 484 | 344 → 120 | 27 → 25 | 2,736 → 2,201 |
| Plan | 83 → 76 | 220 → 236 | 994 → 592 | 64 → 48 | 10 → 3 | 721 → 391 | 344 → 120 | 65 → 23 | 1,966 → 1,450 |
| Inbox | 98 → 94 | 308 → 276 | 2,058 → 1,004 | 67 → 59 | 10 → 3 | 554 → 476 | 344 → 120 | 21 → 21 | 1,237 → 1,224 |
| Numbers | 105 → 99 | 324 → 292 | 3,104 → 1,103 | 64 → 55 | 16 → 8 | 484 → 419 | 344 → 120 | 26 → 24 | 2,495 → 1,966 |
| Settings › About | 248 → 146 | 452 → 352 | 2,294 → 716 | 57 → 49 | 10 → 3 | 539 → 466 | 344 → 120 | 195 → 27 | 6,294 → 1,653 |
| Settings › Models | 135 → 91 | 364 → 292 | 2,798 → 2,501 | 68 → 61 | 18 → 12 | 580 → 502 | 344 → 120 | 37 → 34 | 3,958 → 2,758 |
| Settings › Apps | 102 → 94 | 344 → 308 | 3,273 → 952 | 145 → 140 | 10 → 5 | 539 → 466 | 397 → 172 | 27 → 25 | 3,266 → 2,477 |
| Settings › Usage | 112 → 76 | 336 → 224 | 2,086 → 597 | 59 → 50 | 12 → 4 | 539 → 466 | 344 → 120 | 26 → 24 | 2,607 → 2,112 |
| Settings › Activity log | 101 → 159 | 360 → 336 | 2,183 → 679 | 55 → 47 | 10 → 3 | 451 → 391 | 344 → 120 | 31 → 27 | 2,452 → 1,923 |

The first byte moves by up to 200 ms between runs while slowed: an hour earlier the same pages read 99, 139 and 74 ms where this run has 282, 166 and 159. Models barely moved in total because its last reads refresh, behind the page, what is already drawn.

### A press from one page to another

First new content, then the last text to change (ms), then requests. "Again" is the second time in the same visit.

| To | First | Complete | Requests | Again: first | Complete |
|---|---|---|---|---|---|
| Agents | 139 → 164 | 130 → 158 | 7 → 6 | 116 → 132 | 109 → 127 |
| Work | not measured | 60 → 147 | 14 → 5 | not measured | 64 → 137 |
| Inbox | 81 → 100 | 228 → 60 | 11 → 10 | 52 → 80 | 216 → 35 |
| Numbers | 141 → 110 | 1,355 → 417 | 11 → 9 | 137 → 101 | 280 → 284 |
| Settings | 93 → 131 | 318 → 144 | 9 → 7 | 94 → 77 | 198 → 89 |
| Models | 130 → 96 | 1,748 → 971 | 11 → 13 | 71 → 47 | 1,878 → 943 |
| Apps | 334 → 201 | 446 → 192 | 95 → 94 | 160 → 80 | 385 → 294 |
| About | 313 → 26 | 310 → 25 | 7 → 3 | 352 → 31 | 350 → 29 |
| Chats | 144 → 137 | 132 → 551 | 9 → 12 | 170 → 127 | 162 → 477 |
| A chat | 426 → 362 | 830 → 1,294 | 24 → 15 | 452 → 292 | 768 → 936 |
| Another chat | 214 → 113 | 1,791 → 545 | 24 → 13 | 155 → 146 | 600 → 554 |

Three rows need explaining:

- **Chats and the first chat complete later.** The Agent's details panel now stands open there (#4337). Its parts fill in after the chat, and "complete" counts them. The chat's own content is not later.
- **Work is about 85 ms slower.** Since #4627 a press on Work first asks which board the person viewed last, so the page cannot be prepared while the pointer is on its way. See the questions.
- **Agents, Inbox and Settings** show their first content 20 to 40 ms later than on 23 December, within what one run differs from another here.

### The first opening after an update

Slowed, a fresh web process each time, median of three (#4701):

| | First byte | Ready to press | Settled |
|---|---|---|---|
| Team chat | 2,623 → 790 ms | 3,177 → 1,365 | 5,908 → 3,254 |
| Models | 2,405 → 643 ms | 2,892 → 1,036 | 7,944 → 4,420 |

The wait was every Agent's list of sessions, read by the first person to open a page. The new version now reads them by itself as it starts. What is left is the server loading and warming its own code, at most about 0.3 s: under the half second you set, so I left it.

### A phone

390 pixels wide, the browser's processor slowed four times, the servers not slowed. The fresh openings of `f5ce81d` were read with today's Engine and database, so the real gain is larger.

| Page | Ready to press | Settled |
|---|---|---|
| Team chat | 2,304 → 2,082 ms | 3,860 → 2,391 |
| Long chat | 2,482 → 1,865 | 4,156 → 2,670 |
| Agents | 2,121 → 1,495 | 3,684 → 1,730 |
| Plan | 2,013 → 1,461 | 3,575 → 1,651 |
| Inbox | 1,410 → 1,231 | 2,969 → 1,423 |
| Numbers | 1,872 → 2,027 | 3,428 → 2,578 |
| About | 2,124 → 1,569 | 3,680 → 1,756 |
| Models | 2,413 → 1,938 | 3,981 → 2,395 |
| Apps | 1,748 → 1,755 | 3,312 → 3,015 |
| Usage | 1,508 → 1,559 | 3,066 → 1,932 |
| Activity log | 1,546 → 1,799 | 3,106 → 2,018 |

What limits a phone is the browser's own work, not the server. Presses had become slower on it since 23 December, and #4770 undoes most of that: Chats 482 ms on 23 December, 753 to 849 this morning, 377 to 511 now; Inbox 206, then 469 to 582, now 207 to 289.

## The causes, and what each change brought

Milliseconds unless said otherwise. "Processor" is work done, not time waited: on a live server that loses over a quarter of its processor to other machines, it carries over best.

| What was slow | What it is now | Pull request |
|---|---|---|
| Every page asked for the projects and the Abouts twice, and for the apps whether it showed them or not | Once, and apps only where shown: three calls fewer on nearly every page | #4513 |
| Models asked for every Agent's whole model list to learn that no key is out | Only for Agents that hold a key back. Engine processor for one open 4,737 → 2,777 | #4524 |
| The Engine worked out every Agent's settings again at each read | Only once their files are written: 4,068 → 3,176 | #4527 |
| Numbers and the sidebar asked for each Routine's history by itself | One answer. Engine processor for one open of Numbers 1,809 → 109 | #4545 |
| The details panel asked for its parts before the chat asked for its messages | Messages first. A press to the long chat complete 2,599 → 1,531 | #4546 |
| The first person in Settings after an Engine restart waited for it to load | Loaded by itself. `models` after a restart 18.7 → 2.4 s | #4559 |
| An Agent's Screen was asked about over a socket for each Agent | One socket. Processor for one read about 260 → 96 | #4596 |
| A page read the Company's boards again as its live stream opened | Once | #4608 |
| A message to the main Agent waited for every model the Company may use | It does not. A new chat's message reaches the Engine in 151 ms, not 560 | #4582 |
| Every page downloaded every script of the Inter font | The letters it draws: 352 → 122 KB. On a phone the text's font arrives about 1.5 s sooner | #4613 |
| Scripts were packed again for each person, and loosely | Packed once by the build. A phone's page 813 → 712 KB, 0.4 s sooner | #4649 |
| Each read of a page was a request of its own, each checking the person and Role again | Reads of one moment go together. Team chat 21 → 12 requests, 148 → 100 calls behind them | #4646 |
| About drew every earlier change of every release | Drawn when opened. HTML 202 → 27 KB | #4655 |
| A Team chat read every Agent to open one | One read of its own Agent. Engine processor about 88 → 22 | #4666 |
| A Company's address drew a page only to send the person on | Sent on at once: 63 → 14 | #4667 |
| The database worked out a row's permission again for each row | Once for each read. A page's reads 24.5 → 8.4 | #4669 |
| The Agents' projects and Abouts were read Agent by Agent | One Engine read each: 45 → 4.8 of its processor for the projects | #4677 |
| The first page after an update waited for every Agent's list | Read as the new version starts (table above) | #4701 |
| Models waited for what each Agent makes images with | Read apart, for its one row. With the Engine's hold over, 11.4 → 7.7 s slowed | #4718 |
| A board asked for each waiting Task by itself; Numbers read the boards twice | One read. Numbers' board read 289 → 72 | #4720 |
| Every press made the browser style the whole page again | Only what changed (phone, above) | #4770 |
| Every open page and the worker asked each Agent whether it wrote anything | One question for all. Engine processor a minute with one page open 6,370 → 4,860 | #4773 |

#4689 only repairs a test that stood in the way.

## Three faults on the way

- **#4718 brought a regression, which is mine.** On a cold visit to Models the row "Images are made with" could say "Reading…" for over a second after the rest was drawn, because it was asked last. The suite that runs after the merge caught it (#4749), and another session's #4764, merged, fixes it by asking for it beside the others. The models still do not wait for it.
- **#4773 brought one too, also mine.** An Agent asked of twice in the same moment, by two lists read at different times, was told one answer for both, so the older list could miss what was written until its next read a few seconds later. The suite after the merge caught it (#4803); another session's #4781, on `main` since 10:05 UTC on 24 December, fixes it, with a test. My own fix, #4806, came second and was closed. The same change moved a read that a browser test counts (#4802), which another session has.
- **Presses slowed down during this work, and I found it only in the last reading.** Two style rules made each press restyle the whole page. One came with #4578; the other is in the Kanban board's stylesheet. #4770 removes both, and a test now refuses such a rule.

## What Hermes asked about

- **Team chat and Chats became slower with the details panel (#4337).** Confirmed: the panel's reads left before the chat's own. #4546 puts the messages first; what the panel shows is unchanged.
- **The first Settings open after a restart.** The Engine loaded its messaging platforms (3.5 s) and each Agent's plugins (about 0.4 s each) at the first read. #4559 loads them ahead.
- **Models at 2.7 s.** Opened again, its content is complete at the first drawing, and what the browser then waits for is a quiet refresh of what is shown. A person waits only on the first open after an update, or after someone changed a setting.

## What to read on the live install

| Look at | Expect |
|---|---|
| Chats, Team chat and Models, first opening after an update | About a third of the first byte read last (1.4 s for Team chat); Models settled about 40% sooner |
| The same page 30 s after an update and 5 minutes after | Little difference. If the first is still over 1 s slower, tell me which log lines are slow |
| Log line `reads_together` | One for each request that carried several reads, with each part's time |
| `message_sent`, `ms.open` and `ms.done` | `ms.done` p50 under 300, p95 under 1,000 |
| `settings-parts`: `models` | Well below 3,717 (p50), even when nobody opened it for ten minutes |
| `settings-parts`: `images` | New, and the slowest of that screen. It holds back only its own row |
| `routines`, `keysOut`, `keys` (p50) | Well below 1,498, 10,313 and 882 |
| `/api/board/every?week=1` on Numbers | Once for each open, and no longer among the slowest |
| The Engine's processor with nobody at work and one page open | About a quarter lower, once #4773 is in |
| A real phone: press Chats, Inbox, Agents | Content in about half a second |

Two traps in the browser's network list: `/api/reads` stands for several reads, and Chromium marks it "failed" although every answer arrived; and scripts are named with the release, so the first page after an update downloads them all again.

## Suspected and found fine, or tried and dropped

- **Holding the faces still on a phone as a page opens.** With every animation off, a page settled at most 0.45 s sooner, and for some pages no sooner. Under your half second, and people would see it.
- **Keeping the Engine's compiled Python files between starts.** 0.5 s of a 4.8 s read, for 76 MB, and it would let an Agent change the Engine's code.
- **Holding the image settings longer than ten minutes.** They depend on sign-ins that run out with the clock, so a longer hold could show something false.
- **The panel waiting for the chat's read to end.** The panel came later and the messages no sooner.
- **Loading the web server's code ahead.** At most 0.3 s of a first opening.
- **The rest of the style work on a phone.** Spread over 1,325 rules, none of them worth cutting alone.

## What stands in the way

- **The Engine is one Python process and never idle.** With no page open it uses 5 to 7 s of processor a minute here, all Hermes's own housekeeping. Reads asked together are worked out one after another, so the only real gain is to ask for less.
- **Models still asks for the most.** One Agent's list of models costs the Engine 51 ms, its image settings 44, its keys 18.
- **A live server that loses a quarter of its processor** makes everything above longer by about that much, and unevenly.
- **On a phone, the browser's own work**: about 1.5 to 2 s before a freshly opened page answers a press.

## Questions for Omar

1. **Should Work open a little sooner, or always on the very last board?** It asks at the press, which costs about 85 ms here and one call to the Plan board. Asking as the pointer arrives would win that back on a desktop, with a small chance of opening the board before last when two tabs are in use. I would leave it.
2. **Should scripts keep their address between releases?** An update makes every person download about 600 KB again, although 197 of 216 files did not change. Keeping them would save most of that several times a day, but it changes how an old tab is protected from a new release. It is worth doing only if people open gtmworks over slow connections.
3. **Should one database call answer both who the person is and their Role?** It would save about 6 of the 25 ms each request spends on that. It touches sign-in, so I did not build it.

## Filed for others

On #4650: after an update, a running Turn is not followed again until its Conversation is opened, because the database refuses the read that looks for it.
