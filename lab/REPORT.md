# A Company a year old: what stops being true, and what was done

24 December 2026. Kept current while the work goes on.

A Company of a year was built on the local app and used: 60 people in every Role and 30 who left, 40 Agents, 3,000 chats, a Team chat of 15,000 messages, a private one of 5,000, 25 Plan boards with 4,000 cards (one of 1,200), 1,210 Kanban Tasks, 300 Routines with a year of runs (about 50,000 sessions in the Engine), 200 Skills and 40,000 Activity log rows, in Arabic and English, over 14 months.

**Thirty-one faults were found and repaired, each reproduced first and held by a test that failed before.** They come from three causes, and each cause has one shared answer now:

- **A read that stops and does not say so.** The database's REST layer answers 1,000 rows and no error. `lib/read-whole.mjs` is the one way to read a list to its end, and `tests/read-whole.test.mjs` refuses a new read that has no end.
- **A look at the newest N of what an Agent did.** A Routine that runs each hour makes 8,760 sessions a year, so "the newest 1,000" stops holding a person's own chat within weeks. gtmworks's plugin now asks for the sessions by name.
- **An act sent in one piece.** The gateway refuses an address of more than some 215 ids, and a board's act takes 200. Acts on many go in parts to the end, and say how many were done (`lib/in-parts.mjs`).

## Faults, by what they cost a team

State: **merged** is on `main`; **open** has a pull request on its way.

### 1. An act that reached only part of what it said, or data that is there and could not be reached

| What a person met | State |
|---|---|
| Kanban could not be read at all once its Tasks held a year of words: "The board couldn't be read", for good; Home, Numbers and Waiting on you went with it | Merged, #4784 |
| The Activity log answered "Could not load this page" to every Role but the Administrator at 40,000 rows | Merged, #4811 |
| Archive 700 chats: refused, nothing changed, and the message blamed the Engine. "Archive all" on a Kanban column of more than 200 Tasks: the same, always | Merged, #4734 |
| A Team chat's history could not be read back: "Load earlier messages", or anyone else's message, threw the reader to the end | Merged, #4804 |
| Ten people sending at once in one Team chat: some pages said "Thinking…" for ever and kept a reply that was already in off the page until a reload | Merged, #4827 |
| Search "In messages" found nothing for a person's own words on an Agent many people talk to | Merged, #4780 |
| A Routine's earlier runs ended at ten, so the one failed run of last month could not be opened from anywhere | Merged, #4743 |
| Z after "Archive all" or "Move all" on a list of more than 500 cards said "Nothing to undo." | Merged, #4745 |
| A board's export held the newest 1,000 history entries of 7,200; "Select all" in Archived items meant the newest 1,000; a card's history ended at 200 | Merged, #4745 |
| Settings › Members drew an Agent's switch off for people who have it, so it could not be taken away | Merged, #4706 |
| A reply in a chat of more than 1,000 messages could not be branched | Merged, #4760 |
| "Link a conversation" offered 12 chats and no way to the rest; the sidebar's filter by Agent looked in the newest 20 | Merged, #4767 |
| "Mark board read" marked only the notifications the panel had loaded | Merged, #4748 |
| Restoring one archived Task threw the reader from 193 rows back to 50, and "Show more" skipped one when someone else restored meanwhile | Merged, #4816 |
| All conversations fell back from 199 rows to 50 after one archive, and lost its place on Back | Merged, #4850 |
| On a busy Plan board any change by anyone dropped the older activity a person had loaded | Merged, #4794 |

### 2. A number, a total or an empty result that is not so

| What a person met | State |
|---|---|
| Archived chats came back as current ("Archived · 187" of 300) and lost their title | Merged, #4719 |
| An Agent's cost, kinds of work and hours went "unknown" for good after 2,000 sessions, whatever period was asked | Merged, #4735 |
| A card's front showed no badge though it had unread mentions | Merged, #4748 |
| "Cards found: 50" with 2,143 there | Merged, #4759 |
| Numbers' "more this week" counted the newest 500 log lines only: 812 instead of 1,418 | Merged, #4838 |
| The list of past exports, an Agent's learning and the Screen notes each ended at a number unsaid; the skills hub shows 30 and now says so | Merged, #4823 |
| A day of last year was written as this year's on ten screens: a chat of October 2025 read "Oct 27", like one of two months ago (All conversations, the sidebar, search, the Activity log, the Inbox, a Task, archived Tasks, the bell, the Plan board) | Open, #4890 |

### 3. Something that breaks, times out or freezes

| What a person met | State |
|---|---|
| Copying a board of 1,200 cards said nothing for 11 seconds, and a second press made a second board of 1,200 | Merged, #4829 |
| A Company's day with sixty pages open: one change of a Task made each page read the whole board, the last answer came after 14 s and 11 of the 60 failed. Now 3 s, and none fails | Merged, #4855 |

(The Kanban board and the Activity log, in the first table, are of this kind too.)

### 4. Something a person can no longer find or choose

| What a person met | State |
|---|---|
| A Member who left had no name on their chats, and neither the log nor All conversations could be asked for theirs | Merged, #4777 |
| "@" did not offer the card named exactly that; "Invite" offered 10 of 28 people and did not say so | Merged, #4759 |
| Past 99 notifications the bell's count covered the button beside it, and ran off a phone's screen | Merged, #4849 |
| Two people of one name were the same line in every list one is chosen from, Settings › Members, where one is removed, among them. Each now has their username beside the name, when they chose one | Open, #4872, and #4875 for the Plan board's lists |
| Nine of 25 Kanban boards were never live: past sixteen, the server read a Company's others only when a page asked again, up to 30 s late, and nothing said so | Merged, #4870 |
| In All conversations one long name pushed every count of the Filter panel out of sight, and "12 of 700 shown" stood below 130 choices | Merged, #4842 |

### 5. Something slow because of the size

| What a person met | State |
|---|---|
| The Library read every chat and every Task one by one | Filed as #4814; repaired by #4851, merged. It now reads only the chats and Tasks that hold a file. For a person whose 500 chats each hold one, that is still 500 reads, four at a time: 16 s here, of which 14 s are the stand-in Engine's own work, so a real one has to say (step 6 below). An ordinary Member with 290 files: 5 s |

Met on the way, and not of this size: a star pressed in the Plan board's Switch boards took the focus back from the search a person had gone on to type in. Repaired; its pull request waits for a free place among the three open.

## Left, with the reason

- **An email turned into a card keeps its first 50 files and does not say so** (`addons/plan-board/mail-in.mjs`). Rare, and saying it needs a line on the card that nobody has asked for.
- **Copying a board of more than some 3,400 cards** would pass the 30 seconds the gate waits. The copy would still be made, and the panel would say it failed. Worked out from 11 s for 1,200, not reproduced: no board is near it.
- **A chat page of 50 messages whose tool answers pass 4 MiB together** would read as "couldn't be read". Not reproduced: no page of the seeded chats came near it.
- **Ten branch lines of one chat** are drawn at most. Nobody was found with eleven.
- **While ten Turns end within a second**, a page still catching up can draw a reply's live words a second time for a moment, below the stored one. It was seen on the slow development server for under a minute, and it goes by itself.
- **"Show more" in All conversations** takes longer the longer the list is, as every row stays on the page. Nothing is missing from it.

## Questions for Omar

1. **Two people of the same name, one with no username.** They are told apart by the username each may choose in Settings › Your profile. A person who chose none still looks like their namesake: an email is shown to nobody, by decision, and a Member's joining date is not kept. Should an Administrator see the email when, and only when, two names are the same and a username is missing?
2. **"Failed only" for a Routine's runs.** Every run can be reached now, twenty at a press. For an hourly Routine the one failed run of last spring is still many presses away. A filter is a new feature.
3. **A failed run older than 90 days reads "Finished".** The Engine's plugin keeps how a run ended for 90 days (`look_store.ENDS_FOR`). Keep it for a year?
4. **Ctrl+K shows four of each kind and never archived chats** (settled in #1476). With 3,000 chats, a person who knows a chat's name does not see that there were more than four. A last line "All 37 in All conversations" would need the decision changed.
5. **The Plan board's JSON export holds how many comments a card has, not their words.** The panel says it holds what you can see. Should the words be in it?
6. **"Waits for" in a new Kanban Task is a plain menu of every Task**, 1,210 of them. It can be typed into by the first letters only. A search field there is a new control.
7. **The sidebar draws every waiting chat**, however many (300 here). It is meant so that none is missed; at 300 the list is the whole sidebar.
8. **A new Kanban Task's "Skills" is a line to type in**, with no list of the 200 there are. A name typed wrong is found out only later. A picker there is a new control.

## For Hermes: what could not be judged here

The pages here ran on a development server with a stand-in Engine, so times on a real one are still to be seen. Each takes a few minutes on the live install:

1. **Activity log as a Contributor.** Sign in with a Contributor, open Settings › Activity log. It opens in under two seconds, and its total is not larger than an Administrator's.
2. **The longest Team chat on a phone.** Open it, press "Load earlier messages" five times. After each press the message you were reading is still where it was. Note whether scrolling is still smooth after the fifth.
3. **Usage of the Agent with the busiest Routine**, 90 days. Cost and hours have numbers, not "unknown".
4. **The oldest archived chat.** Open All conversations › Archived and go to the end. The oldest has its own title, not its Agent's name.
5. **A Routine's oldest run.** Open the oldest Routine, "Show older runs" to the end. The last line says no older run is kept.
6. **The Library.** Time it from the press to the list, now that #4851 is in. More than 5 seconds is worth a finding.
7. **Kanban.** Open the board of the busiest Company. If it says it cannot be read, note how many Tasks it has.
8. **Two or three people write in the same Team chat in the same few seconds.** Each sees every message and every reply once, and "Thinking…" goes when the last reply is in.
9. **Many pages at once.** At a busy hour, with several people on the Kanban, watch a Task move while an Agent works. It moves on every page within some seconds, and none says the board couldn't be read.
10. **The seventeenth board.** In a Company with more than sixteen Kanban boards, open the newest in two windows and add a Task in one. It shows in the other in a second or two, not in thirty.

## Tried and found sound

- **Pages of a list.** All conversations, the Activity log with its filters, the Inbox, the bell, comments, a board's activity and a person's own: read to the end while someone else added, removed and moved things. Nothing was skipped or shown twice.
- **Acts on many.** Mark everything read; move 300 cards (1.7 s for a list of 353); archive every card of a list (1.2 s); sort it (0.2 s); drag it; delete a board of 1,200 cards (0.2 s); select 20 cards, which is a recorded limit and says so.
- **The longest private chat.** All 5,000 messages reach the first one, each once. It is whole in its export.
- **Ten people in one Team chat of 15,000 messages** see every message and reply once within some seconds, with the repair in the first table.
- **Many pages left open.** Sixty sidebars asking for news every few seconds: half are answered within 49 ms, 95 of 100 within 66 ms, and the machine is at rest between.
- **Back to where one was.** Every column of the Kanban at 722 Tasks, on a computer and a phone, Waiting on you and the Activity log open where they were left. The Agents page opens at its top, which is one screen long. The Library opens the file that was open, and closing it goes to its row, 290 files down.
- **The Library** is complete: its count is the Engine's own for an Administrator and a Contributor.
- **Settings › Routines** lists 304 of 304, **Usage** 40 of 40 Agents.
- **Menus and pickers**, by keyboard, mouse and thumb, at 1,280 and 390 px: the Kanban's Specifier, sort and card menus; sort and filter in Settings › Members and in Routines (304 rows); "@" and "+" in a chat; the Activity log's Who (172 names); the sidebar's view menu (124 choices); Skills (203); the Plan board's own. Each opens on its present choice, reaches its last line and stays on the screen.
- **At 390 px**, as a Manager, a Contributor and a Viewer: Home, Kanban, Plan board, Agents, Library, Activity log, All conversations, Settings › Members, Skills. No page is wider than the screen.
- **The server starts** with all of this in it: every page answers, and all 25 boards are read and live within seconds.
- **Departures.** Removing a Member, and removing an Agent whom 2,500 chats were with, take under half a second in the database.
- **The database's access rules.** Only the Activity log's asked too much for each row. The others were measured: 0.2 s or less.

## Every cut in the code

What each place cuts, whether the screen says so, and what was done. "Right" is a cut that a person can go past, or that nobody meets.

### The app (`app/`, `components/`, `lib/`, `worker/`)

| Where | What it cuts, and at what number | Said on the screen? | What was done |
|---|---|---|---|
| app/settings-page.tsx:104 | access rows, 1,000 (API) | no | Fixed, #4706 |
| app/settings-page.tsx:116 | member_audit, 1,000 (API) | no | Fixed, #4706: the newest 200, said, with a link to the log |
| lib/engine/routines.mjs via lib/agent-routines.mjs:123 | runs, 10 | no | Fixed, #4743 |
| lib/sidebar.mjs:104, lib/sidebar-chats.ts | 20 newest + marked | link "All conversations"; filter/counts no | Fixed, #4767 (the filter); a group's count is of the chats listed, and "All conversations" is under them |
| app/conversation/linked-chat.tsx:138 | 12 chats | no | Fixed, #4767 |
| app/conversation-archive-actions.ts:20,:94 | ids, 500 | archive: partial toast; read: looped by client | Fixed, #4734 |
| app/recent-chats.tsx:88 | parts of 500 | n/a (loops) | Right |
| lib/conversation-list.ts:62,:64 | sessions 100 then 1,000; confirm 50 | no | Fixed, #4719 |
| app/c/[slug]/numbers/page.tsx:66 | agent log, 500 | no | Repaired, not merged yet |
| lib/command-search.mjs:49,:104,:112 | 4 per group; recents | no | Stays: settled in #1476. A question below |
| app/api/screen-notes/route.ts:37; lib/outside-assistant-notes.ts:46 | 500 notes | no | Fixed, #4823 |
| lib/agent-seers.mjs:99 | pages of 1,000, unstable order | n/a | Fixed, #4706 |
| app/all-conversations-actions.ts (message search), Engine searchLimit=100 | 100 best hits of a whole profile (lib/engine) | no | Fixed, #4780 |
| lib/conversation-list.ts:184 ; lib/conversation-projects.mjs:74-77 ; lib/conversation-branch.ts:139 ; lib/company-board.mjs:268 ; lib/company-engine.mjs:35 ; lib/good-morning-switch.mjs:35 ; lib/profile-shares.mjs:27 ; lib/conversation-branch-adoption.mjs:48 ; lib/conversation-turns-resume.mjs:19 ; lib/agent-seers.mjs:14 ; lib/agent-replies.mjs:31 ; lib/ready-role-marks.ts:50 | page through everything | n/a | Right (paged) |
| lib/conversation-branch.ts:112/156 | 10 branches per chat | no | Left: ten branch lines of one chat |
| lib/activity-log-read.ts:114 | 50 a page, cursor, exact count | yes | Right |
| app/agent-details-server.tsx:54 | newest log rows, exact count read | panel tab, "recent" | Right |
| app/shell-bell.tsx (50) ; app/inbox.tsx InboxNotes | pages with "Show more"; "50+" | yes | Right |
| lib/approval-queue.ts:49 (fallback only; normal path is jsonb company_page_reads) ; waiting_list rpc direct | 1,000 (API) if fallback | no | Stays: only when the first read of the page fails |
| app/c/[slug]/numbers/numbers-board.tsx:156, charts.tsx:129, campaigns.tsx:73 | 6 / 6 / 10 rows | yes, "Show the rest / all N" | Right |
| app/c/[slug]/[[...section]]/home-board.tsx:72 | 5 newest cards | heading is a summary | Right |
| app/c/[slug]/[[...section]]/skills-list.tsx:130 | 8 faces | yes, "on for N of M" | Right |
| app/conversation-composer.tsx:164-166 | "@" 2 per kind, 20 when typing | no | Stays: typing narrows it, and "Link a conversation" finds any (#4767) |
| app/conversation-composer.tsx:188 | 3 most used (extra group) | yes | Right |
| app/conversation-composer.tsx:848 | files per message | toast on overflow | Right |
| lib/conversation-filter.mjs:21 ; app/all-conversations-actions.ts:53 ; app/c/[slug]/chat/[[...agent]]/page.tsx:97 | 100 chosen; query 200 chars | n/a | Right |
| All conversations rows | 50 a page, "Show more", counts over all | yes | Right |
| Board bulk (lib/task-id.mjs bulkLimit=200; app/board-bulk.tsx:129,163; board-menu.tsx:53) | 200 cards | yes, bulkTooMany | Fixed, #4734: any number, 200 at a time |
| app/board-archive.tsx, lib/company-board-archive.mjs | 50 a page with total | yes | Counted right; its place was lost on a restore: fixed, #4816 |
| Library (lib/library.ts, library.tsx) | none; archived boards left out; `partial` | libraryPartial | Right (speed only) |
| app/c/[slug]/[[...section]]/library.tsx:137 | preview 200,000 chars | Download stays | Not a list (a text's or a file's size) |
| app/board-delete.tsx:59 | 8 running tasks named | names a sample | Stays: a sample of names, with the count beside it |
| lib/sidebar.mjs:133/135/150 and SQL sidebar_view_fits | 200 ids, 20 saved views | n/a at this size | Right |
| lib/screen-note-pictures.mjs:14,:26 | unpaged 1,000; drops 100 a pass | worker | Fixed, #4706 |
| lib/agent-replies.mjs:22 ; lib/company-work-faults.mjs:26 ; lib/session-word-reads.ts:15 ; lib/holding.mjs:63 ; lib/together.mjs:24 ; SQL *_work / *_due batch limits (100/200/500) | worker/batch sizes, repeated | n/a | Right |
| lib/conversation-writers.mjs:43 ; lib/conversation-links.mjs:51,142,156 ; app/agent-details-server.tsx:55 ; lib/conversation-turns-resume.mjs:32 ; lib/conversation-session-marks.ts:71 | `.in()` of one page or of open turns | n/a | Right |
| SQL adopt_engine_agents stops at 100 added (schema.sql:221) | one call | n/a | Not reached at this size not at 40 Agents |
| SQL channel_list 500 | channels off | n/a | Right |
| Text-length cuts: lib/error-reporting, diagnostics, redact, activity-log.mjs:71, agent-routines titles 200, company-board-cards limits, company-card-files, outside-assistant-mark, media-tags, screen-notes-layer, toasts/previews 40-50 chars, hashes `.slice(0,8/10/16)`, dates `.slice(0,10)`, parser `.slice(0,at)` | text, not lists | n/a | Not a list (a text's or a file's size) |

### The Plan board (`addons/plan-board/`; `store/`, `routes/` and `page/` are inside it)

| Where | What it cuts, and at what number | Said on the screen? | What was done |
|---|---|---|---|
| routes/board-export.mjs:11,38; routes/workspace.mjs:51,59 | export activity 1,000 | no | Fixed, #4745 |
| store/notifications.mjs:269 + page/notes-live.js:30 | card badges from 50 notes | no | Fixed, #4748 |
| store/undo.mjs:30,38,49 | undo reads 500 entries | wrong words `nothingToUndo` | Fixed, #4745 |
| store/undo.mjs:30 `largestTries=20` | acts tried before giving up | `nothingToUndo` | Stays: twenty acts already undone in a row |
| store/board-menu.mjs:225,227 | archived cards / lists 1,000 | no | Fixed, #4745 |
| store/board-menu.mjs:242 | archive act 1,000 ids | page sends at most 1,000 | Right |
| app/shell-bell.tsx:147-151 | board group marks loaded only | no | Fixed, #4748 |
| store/search.mjs:19,134 | boards 20 | no | Fixed, #4759 |
| store/search.mjs:19,116 | cards 200 | `searchMost` | Right, and said |
| page/search.js:220 | count = loaded | Show more only | Fixed, #4759 |
| page/search.js:204 | 25 a page | `searchShowMore` | Right |
| page/search.js:87,98 | drop: 6 recent boards, 5 results | "Search all" link | Right |
| page/mention-links.js:70-74 | 20 searched, 4 cards, 3 boards | no | Fixed, #4759 |
| page/mention-links.js:33; store/mention-links.mjs:16 | 100 ids a batch, loops | n/a | Right |
| store/comments.mjs:275 | card history 200 | no | Fixed, #4745 |
| store/comments.mjs:66 | comments 50, cursor (at,order,id) | `loadOlderComments` | Right (tie-safe) |
| store/activity.mjs:108-115; page/activity.js:18 | board activity 50 (max 200), id cursor | `loadMore` | Pages were right; the loaded ones were lost on another's change: fixed, #4794 |
| store/home.mjs:138; page/me.js:123 | my activity 50, id cursor | `loadMoreActivity` | Right |
| store/home.mjs myCards; page/me.js:90 | no SQL limit; 50 shown | `loadMore` | Right |
| store/notifications.mjs:72,275; app/plan-notes.ts | bell/Inbox 50, id cursor | `bellMore` | Right |
| store/notifications.mjs:104,311; app/shell-bell.tsx:142 | Undo of mark-all up to 10,000 | no Undo offered above | Right |
| store/members.mjs:127,133 | invite picker 10 + 10 | no | Fixed, #4759: up to 100, scrolls, says when there are more |
| page/comment-editor.js:63-64; description.js:360,369 | @ list 8 members, 4 Agents, 8 emoji | typeahead, no words | Right (narrows by typing; minor for identical names) |
| store/company-views.mjs:21,49-52 | 2,000 cards | `companyViewsMore` (sorting by other columns sorts those 2,000 only) | Right, and said |
| store/company-views.mjs:33,39; page:60 | 500 offered, 100 picked | "N of M" | Stays: the legend says "N of M"; not reached at 25 boards |
| store/workspace.mjs:16,43 | Home Up next 8 | a highlight | Right |
| store/workspace.mjs:18,96 | past exports 50 | no | Fixed, #4823 |
| store/home.mjs:26,87; store/recent-cards.mjs:14,47 | recent boards 4/5, cards 4, to attach 8 | "recent" | Right |
| store/abuse-reports.mjs:23,70 | 50, cursor | paged link | Right |
| store/automation.mjs:135; page/automation.js:443-447 | rule log 50 | `ruleLogMore` / `ruleLogNoMore` | Right |
| page/rule-log.js:15,38 | popover 10 runs | `ruleLogLast` | Right, and said |
| store/rule-runs.mjs:37,320,338 | 200 entries, 50 dues per pass | later passes take the rest | Right |
| store/bulk.mjs bulk 20; page/bulk.js | selection 20 | `selectionFull` | Right, and said |
| store/acts.mjs:34,43-45 | AI proposals 30 items, 12 lists, 20/100 cards | refused with words | Right |
| store/checklists.mjs:15 (500/200); custom-fields.mjs:22 (50/50); tiles 12; saved searches; lists.mjs:19 card limit 5,000; stickers 30 | caps on making | refused with words, or control hidden | Right |
| store/lists.mjs:252-291 | move all / archive all: no cap | n/a | No cut |
| store/boards.mjs contents | whole board, no limit | n/a | No cut |
| reports.mjs:17,54 | report card 16,384 chars | `reportMore` | Right, and said |
| page/calendar-view.js:264 | 3 a day | `showAllOnDay` | Right, and said |
| page/dashboard.js:82 | pie slices | "Other" with shown/of | Right, and said |
| page/filter.js:187-189 | first members/labels as boxes | rest in a dropdown | Right |
| page/board-menu.js:77,229 | 4-5 faces | `+N` | Right, and said |
| page/timeline.js:126; lists.js:441 | 2-3 faces on a row/front | +N or card opens all | Right |
| mail-in.mjs:12,222 | 50 files | no | Left: see "Left, with the reason" |
| app.mjs:127; contract.mjs:439,461 | 50 recipients, 100 files listed by gate | n/a | Right |
| routes/requests.mjs (64 KiB, 128 KiB, comment); notifications largestUndo; board-import 32 MB; contract largestFile 10 MB | body sizes; a 1,000-id archive act is about 40 KB | refused with words | Right |
| lib/plan-board-gate.mjs:604 | 30 s for the Add-on's answer | 503 | Measured: 1,200 cards copy in 11 s, 3,400 would not fit 30 s. See "Left" |
| page/shared.js:80 | queued write 300 s | said as lost | Right |
| live.mjs:30,36 | frame 64 KiB, 1 MiB behind: socket closed, page rereads | n/a | Right |
| smtp.mjs, push-out.mjs:29,32, push.mjs | email/push text and timeouts | n/a | Right (text length) |
| cards.mjs, rows.mjs, labels.mjs, board-import.mjs, contract.mjs, description-files.mjs, attachments.mjs, rules.mjs, search-query.mjs, export.mjs:75, dashboard.js:123 name slices | text-length limits (names, descriptions, messages, file names, chart labels) | refused or shortened | Not a list (a text's or a file's size) |

### The Engine: its plugin and its client (`lib/engine/`)

| Where | What it cuts, and at what number | Said on the screen? | What was done |
|---|---|---|---|
| plugin_api.py:791; lib/engine/sessions.mjs:200; lib/conversation-list.ts:62 | newest 100 then 1,000 sessions per profile | no | Fixed, #4719 |
| lib/conversation-list.ts:64 | 50 unseen sessions confirmed per read, batches rotate | n/a | Not a list (a text's or a file's size) |
| lib/engine/sessions.mjs:146,188 | 100 sessions a page (Engine) | callers | see callers below |
| lib/engine/bot-chat.mjs:104,115,132 | Bot Chat by title in newest 100 (fallback only, after plugin and canonical) | no | Stays: only with an Engine older than the plugin |
| lib/conversation-branch.ts:37,46 | titles read from 10 pages (1,000 sessions); past it the Engine names the branch | no | Right (naming only) |
| lib/conversation-drift.mjs:11; conversation-branch-adoption.mjs:15 | 5,000 sessions | no | Fixed, #4719 |
| lib/conversation-branch.ts:141 (branchesMost=10) | 10 branch lines drawn of one chat | no | Left: ten branch lines of one chat |
| lib/engine/sessions.mjs:116 | search 100 hits | no | Fixed, #4780 |
| lib/conversation-search.mjs:38 | box keeps 8 message hits, draws 4 | group of 4 | Right (command box) |
| lib/engine/sessions.mjs:568 | 50 messages a page, `more` honoured (lib/conversation-messages.ts:530, team-chat.tsx:152-157) | load older | Right, and said |
| lib/engine/sessions.mjs:570 (turnPages=10) | a turn read back 500 messages | no | Not a list (a text's or a file's size) (edge) |
| lib/engine/sessions.mjs:573 (searchedPages=20) | 1,000 newest messages: branch; files only on an older plugin; find only when unnamed (turns/asked-row.mjs) | see F5 | Fixed, #4760 |
| lib/engine/sessions.mjs:327,332 readSession | 500x20 = 10,000 messages OLDEST first (newest lost) | no | unused by any screen (only tests call readAgentSession, lib/company-apps.mjs:174). Latent |
| lib/engine/sessions.mjs readSessionFiles; session_reads.py FILE_ANSWER | loops on `more` until whole | n/a | Right |
| session_reads.py:57 MOST=500, :153 MOST_BELOW=49, :370 MOST_ROWS=50 | page/row caps; callers within them | n/a | Right |
| session_reads.py:295 MOST_ASKED=200; lib/session-word-reads.ts:22,45 | ids a request; caller batches | n/a | Right |
| lib/engine/sessions.mjs:70 exportLimit 64 MiB | export refused above | generic failure | Not reached: 5,000 messages export whole |
| usage_outcomes.py:59 MOST_SESSIONS=2000 | all-time sessions | untrue words | Fixed, #4735 |
| lib/engine/sessions.mjs:959,973 slice(0,200) | name text length | n/a | Not a list (a text's or a file's size) |
| lib/engine/routines.mjs:644 (10, max 20); plugin_api.py:703 (100) | runs of a Routine | no | Fixed, #4743 |
| lib/engine/routines.mjs:473 (3, max 10) | replies read | n/a | Right |
| routine_week.py RUNS=100; routines.mjs:545,562 | runs a week per Routine | yes, `numbersRoutineTimesAtLeast` | Right, and said |
| routine_week.py:17 LEDGER=500; ran_since | partial ledger counts every job as maybe run | n/a | Right |
| plugin_api.py:714 list_executions(job,500) | older ones looked up one by one | n/a | Right |
| routine_looks.py:253 (500 fires), :267 (50 swept per fire) | statuses / sweep | n/a | Right |
| routine_looks.py:212; odoo_records.py:28 MOST=200 | records told to a Run | yes, "first N of M; the rest come with the next run" | Right, and said |
| work_faults.py:37,139 (1,000); lib/company-work-faults.mjs:55 | profiles / newest failed requests in 7 days | n/a | Right |
| acts.py:19 KEEP=1000, :57 (500); lib/agent-acts.mjs:112,142 | newest 1,000 acts a profile; reader pages by cursor | n/a | Right (loses lines only if the worker is down for 1,000 acts) |
| lib/company-board-bulk.mjs:38 bulkLimit=200 | ids a bulk act | bar: yes `bulkTooMany`; Archive all and drags: no | Fixed, #4734 |
| lib/company-board-archive.mjs:24,124 archivedPage=50 | archived page, `next` drawn as "Show more" | yes | Counted right; its place was lost on a restore: fixed, #4816 |
| task-window.mjs:92 tail=100000 bytes | Run log tail | yes `cwLogTruncated` | Right, and said |
| board.mjs:30,61,239,245,249 | warning kinds 20, skills 64, artifacts 32, error 2,000, names 255 | no | Not a list (a text's or a file's size) (per card, not reached by size) |
| skills.mjs:342,360 | 200 learning steps | no | Fixed, #4823 |
| memory.mjs:12,31 mostNotes=200 | memory notes | no | Not reached at this size (memory is character-limited, unlikely) |
| skill-hub.mjs:55,63 | 30 hub results | no | Stays, and says so, #4823 |
| skill-hub.mjs:82,84 | 50 scan findings, 200 files of one hub Skill | no | Not reached at this size (rare) |
| apps.mjs:211 slice(0,500) | tool names of one app | no | Right (not reached) |
| marks.py:87-112 | 64 providers, 500 models, 1,000 members, 200 agents each | n/a | Right |
| webhooks.mjs:22,48 | 100 / 20 events of one webhook | no | Right (not reached) |
| webhooks.py:45 MOST=50,000 chars | event text to a Run | yes, in the text | Right, and said |
| zips.py:39-49 | ZIP limits | refused or `truncated` to the Agent | Right, and said |
| files.mjs:175 boundedBytes, previews; library.py:43 (25 MiB) | file sizes | `truncated` / `tooLarge` | Right, and said |
| transport.mjs:49 bodyLimit 4 MiB | any JSON answer | read as unreachable | Fixed for the board, #4784; every other answer keeps the 4 MiB |
| lib/conversation-list.ts:173-183 rowsOf; conversation-branch.ts:146-152; adoption driftPage | database reads paged past 1,000 | n/a | Right |
| lib/all-conversations.ts conversationPageSize=50 | list page with `next` and total counts | yes | Right, and said |
| lib/conversation-filter.mjs:20-22 | 100 agents / owners chosen, 200 chars of query | no | Right (under the sizes given) |
| routines/runs/sessions/secret/speech/soul text `.slice` (routines.mjs:339-346,628,658; runs.mjs:91-235; bot-chat.mjs:301; speech.mjs:174,205; models.mjs:165; curator/engine text) | text length | n/a | Not a list (a text's or a file's size) |
| lib/board-stream.mjs (`mostRelays`) | Kanban boards of a Company followed live, 16 | no | Fixed, #4870: every board the Company has is followed |

## Building the Company again

`lab/year/`, on this branch. With the local app up (`npm run cloud:up`), start `hermes.mjs` in place of the fake Engine, then run `seed.mjs`. It may be run again: it clears what it made and makes it anew. Test data only.
