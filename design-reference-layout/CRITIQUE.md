# Critique · gtmworks layout, round 10 (final)

- **Reviewed:** `app/index.html` and everything it loads, including round 10's files:
  - `r10-roles.js`, `r10-ui.js`, `r10-homes.js`, `r10-innov.js`, `round-10.css`;
  - code fingerprint `5c88aeb26bd2036df7d443b5e41b1436`, the md5 NOTES names, re-measured here. Every run printed "round-10 final".
- **Date:** 2026-12-18.
- **Judged against:** `BRIEF.md`, `ROUND-10.md` (with the role rules at the top of `ROUND-8.md`) and `NOTES.md` "Round 10"; compared with `critique/round-9.md`.
- **How it was walked:** headless Chromium at 1440 × 900 and 390 × 844, as each "View as" role (Administrator · Omar, Manager · Mona, Contributor · Karim, Viewer · Nour), switching role on every route. Every check ran in the foreground, in parts of a few minutes.
- **Re-run here:**
  - **The walk,** with scroll positions, on four of its eight runs: Contributor 1440, Viewer 1440, Administrator 390, Viewer 390.
  - **The leak test,** a sample of each part:
    - typing, the Viewer at 390;
    - touch, the Contributor, and the Viewer red;
    - mouse drags, the Contributor at 1440;
    - calls, the Viewer at 390, 320–639;
    - clicks, the Contributor at 390, screens 9–17;
    - "Partner webinars" as Karim at 390, 0–319, and its red run at 1440;
    - the write-table red;
    - the board-membership oracle, red and green.
  - **Every feature check NOTES lists for A–D**, with the same scripts on the same build.
- **New attacks the round's tests don't make:**
  - **Karim on "Partner webinars" before joining,** through the new paths:
    - the `@` key;
    - a real mouse drag, and press-and-hold touch drags of a card and a list;
    - the right-click menu (0 enabled items);
    - hover keys Space, C, −, 1 and V;
    - Tell Lead;
    - a direct `r10Mention`.
  - **Every new round-10 action called directly as the wrong person:**
    - Karim on Omar's c1: link, tile, put-back, remove-files, float;
    - Nour: link, answer, continue, restart, select-all, give;
    - Mona: the Power-Up portal;
    - Karim: Add a skill.
  - **Lead:** 19 new sentences, typed into the real Table box.
  - **The AI board:** 10 new descriptions.
  - **⌘K** person results.
- **Coverage:** every quoted label in `FEATURES.md` (139), `PLAN-BOARD-OPTIONS.md` (133), `TRELLO-GAPS.md` (41, plus 52 Missing/Partly rows) and `AGENTS-HERMES.md` (214 quoted strings and the 102-row table) was searched in the code. A match only in `system/data.js` didn't count, and each gap was confirmed by hand.
- **Screens judged by eye:** 25 screenshots of round 10's screens at both sizes.
- Every finding below was reproduced here before it was listed.

**Verdict.** Round 10 is the first round with no role leak I could find, by any input. Every gate held:
- **Karim before joining "Partner webinars":** `@`, mouse and touch drags, right-click, hover keys, Tell Lead and direct calls all changed nothing, and each answered "Join the board to change it." (comments: "Only board members can comment…").
- **Every new action, called as the wrong person:**
  - the five conversation actions on Omar's c1 refused Karim;
  - Nour's link, answer, continue, restart, select-all and give were refused;
  - Mona's four portal actions were refused;
  - Karim's Add a skill was refused.
- **The Viewer rule holds everywhere:** Nour has 0 boxes on Team chat, c10, `#/chat/lead`, the Agent page and the dock, and ⌘K offers her no "Ask Lead".
- **The round's own tests reproduce:**
  - walk 196 / 131 / 319 / 186 states, every count 0;
  - typing 43 fields, 0;
  - touch 4 of 4 moved, red 4;
  - calls 313, 0;
  - clicks 146, 0;
  - "Partner webinars" 311, 0, and its red catches `tplNew`.
- **All twelve round-9 Missing items work,** and so do the three weak homes.

It can be built. What's left is polish and one privacy question:
- **"Link a conversation" offers Karim's private c10 to Omar.** The filter that picks the rows matches every conversation, so another person's private conversation can be handed to Lead in your own message.
- **An Agent's question never reaches a person.** Ads Analyst's question on t8 sits in the task window below Description and Waits for. It isn't in anyone's Inbox, and the task card says "Stale".
- **Lead still over-reaches on one shape of sentence.** "archive every card that Karim made" previews archiving the 3 cards Karim is *on*, with Apply.

## Scores (round 1 → 10)

| Dimension | R1 | R2 | R3 | R4 | R5 | R6 | R7 | R8 | R9 | R10 | Band |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Philosophy consistency | 7 | 8 | 8 | 8 | 9 | 9 | 9 | 9 | 9 | **9** | Excellent |
| Visual hierarchy | 6 | 6 | 7 | 7 | 7 | 8 | 9 | 9 | 9 | **9** | Excellent |
| Detail execution | 5 | 6 | 7 | 7 | 7 | 8 | 8 | 9 | 9 | **9** | Excellent |
| Functionality | 6 | 7 | 8 | 7 | 7 | 7 | 7 | 8 | 9 | **9** | Excellent |
| Innovation | 6 | 7 | 8 | 8 | 8 | 9 | 9 | 9 | 9 | **9** | Excellent |
| **Mean** | 6.0 | 6.8 | 7.6 | 7.4 | 7.6 | 8.2 | 8.4 | 8.8 | 9.0 | **9.0** | |

The mean holds at 9.0. Every round-9 reason for not reaching 10 is fixed, and the round adds no leak. Each dimension stops short of 10 on a smaller, newer item, listed below. None of them blocks the build.

**Why each score:**

- **Philosophy consistency, 9 (=).**
  - Round 9's three splits are closed:
    - a Viewer and an Agent get one answer on every surface;
    - refusals come from one function and name the next step (Viewer / can join / Observer / closed, each measured);
    - the write table refuses by default (red: an unnamed prefix saved for Nour when treated as personal; refused otherwise).
  - Not a 10:
    - **Privacy of private conversations.** "Link a conversation…" lists every conversation, including Karim's private c10 for Omar. The filter `GW.ownConvo(c) || !c.by || c.by !== GW.me` is true for every row. Reading another person's private conversation is allowed in this product, but handing it to an Agent inside your own message is a different act. The rule ("private to the person who started it") doesn't say it may be shared.
    - **Nour's dock opens on "Private".** The tab she can never use is selected, while the Team chat she may read is a tap away.
    - **The comment refusal on a board you can join** says "Only board members can comment on this board." It doesn't name "Join board", as the edit refusal now does.
- **Visual hierarchy, 9 (=).**
  - Round 9's items are fixed:
    - the bell has one icon per row (Omar 1,1,1,1,1,0 at 390);
    - Inbox reads "Inbox · 1 mention" for Karim and Nour;
    - Numbers ends at "Waiting on Omar · Why" (201 px against 231 at 390, 171 against 193 at 1440);
    - the board name says it opens the switcher.
  - Not a 10:
    - **The phone conversation page is mostly furniture.** On c1 at 390, "Lead's work" (goal, two steps, a running job), the pasted tile and the box take 474 of the 655 px between the head and the tab bar. The transcript gets 181 px. At 1440 they take 373 of 780, and the transcript gets 408.
    - **An Agent's question is buried.** In t8's window, "Question from Ads Analyst" comes after Status, Description and Waits for, below the fold on a phone. The card front says "Stale". It is the only thing on that task waiting on a person, and it isn't orange anywhere.
    - **The phone "Join board" button is a bare "+".** Its label doesn't fit the 44 px button, and the "Join the board to change it." line is hidden below 720 px. On a phone, Karim sees "+" beside Filter and ⋯, which reads as "add".
- **Detail execution, 9 (=).**
  - The walk reproduces: 4 of 8 runs, 832 states, every count 0.
  - Two real faults were found and fixed during the round: c1's box had sat 1,600 px down since round 8, and a Settings section drawn for a role that can't see it threw an error.
  - Not a 10:
    - **The loaded video's play control is the send arrow** (`icon('send')` in the embed frame).
    - **"Nothing loads from mermaid until you ask."** Mermaid is a format, not a site; the preview is drawn locally.
    - **The floating box floats "Lead's work" too.** At 1440 the floating layer is 373 px tall and covers the transcript's middle; only the box should float.
    - **"Delete" on a custom Power-Up used on a board** deletes at once (Undo only). Other company-wide deletions here ask first.
    - **A missing list in a Lead sentence gets the general help line.** On "Partner webinars", "… move it to Review" says what Lead can do instead of "There's no list called 'Review' on this board."
- **Functionality, 9 (=).**
  - 0 leaks in every part, re-measured on a sample of each.
  - All twelve Missing homes work, measured one by one:
    - Add a skill; Load video and preview; grip and arrow keys (Shift = 64 px); Put it back as text; paste becomes a tile, and an address becomes a link tile;
    - a linked conversation by drag and by click; Remove /clear;
    - Reclaim first, on and off; Select all visible 11/11; Continue and Start over; Child results 1 of 2;
    - `@`; touch hold-drag 4/4 (a swipe scrolls 0 → 362 px and moves nothing).
  - The three weak homes work: Send answer, Specifier, the portal (make, new key, delete with Undo).
  - Not a 10:
    - **⌘K's person results are a dead end.** Picking "Mona" toasts "Mona’s profile opens in a later round." (`system/shell.js:751`). The member card's "View profile" already has a home in Settings › Members.
    - **An Agent's question isn't in Inbox** (above). The task window has the only way to answer it.
    - **The call part still prints 12 errors** from direct calls with made-up arguments (`askRun`/`askImage` without a card, `approve`/`decline` with a dummy button, `auPage` without a page). These can't be reached by a click, but in the real product the same functions should return early.
- **Innovation, 9 (=).**
  - Every round-9 example reads right, re-measured:
    - "due tomorrow / next week / Friday / Dec 20 / next quarter" are named back, with no Apply;
    - "except Mona's" leaves 2;
    - "the VAT reel" is one card;
    - "give … and move it" keeps both;
    - "rename … and archive …" is two actions;
    - "assign" reads as give;
    - the four Arabic verbs work;
    - the AI board puts "for X" in the title and the brief.
  - Not a 10, because the reading is still keyword-shaped at the edges. Misses that still offer Apply, or say the wrong thing:
    - **"archive every card that Karim made"** previews archiving Karim's 3 cards (he's a member; "made" isn't read). Apply is offered.
    - **"assign the overdue cards to Karim and Mona"** reads Mona as a filter: "0 of the cards Mona's, overdue". Apply is offered, though it does nothing.
    - **"archive the cards due in two weeks"** answers "There's no card called 'due two weeks'": the date check reads digits ("in 2 weeks") but not words.
    - **"rename Triage to Inbox and Review to QA"** answers about "cards labelled Q&A": the second rename is read as a label.
    - **«انقل الريلز للـ Review»** gets the "four verbs" help line although it has one: «للـ» isn't read as "to".
    - **The AI board falls back to To do / Doing / Done** for "Content plan" (the product's core use), "Sales pipeline for B2B leads", "Landing page redesign …" and any Arabic description. "Giveaway on Instagram" gets the Instagram stages, not a giveaway's.

## What a 10 needs

- **Philosophy → 10:**
  - "Link a conversation" lists only your own conversations and the Team chats you may read.
  - A Viewer's dock opens on Team, and hides the Private tab.
  - The comment refusal goes through the same refusal function ("Join the board to comment.").
- **Visual hierarchy → 10:**
  - On a phone, "Lead's work" collapses to one line ("Lead's work · 2 steps · 1 running"), so the transcript keeps at least 60 % of the height (today 181 of 655 px).
  - An Agent's question sits under the task title in the waiting colour, and appears in the asked person's Inbox.
  - The phone Join board shows its words.
- **Detail → 10:**
  - A play icon.
  - "Loads when you ask" for local previews.
  - Only the box floats.
  - A confirm on deleting an in-use Power-Up.
  - Lead names a missing list.
- **Functionality → 10:**
  - ⌘K's person opens their row in Settings › Members (or the member card).
  - Agent questions flow to Inbox.
  - The five functions return early on bad input.
- **Innovation → 10:**
  - Unread relations ("made", "created", "by") are named back.
  - Two people in one "give" are both added.
  - Number words count as dates.
  - Every rename in a sentence is read.
  - «للـ» reads as "to".
  - The AI board has stages for a content plan, a sales pipeline and a page redesign, and reads Arabic descriptions.

## What improved since round 9 (checked here, not taken from NOTES.md)

- **The Viewer rule** on every path, measured as Nour (table in NOTES reproduces):
  - c10 is Karim's ("Private: only Karim and Lead write here.");
  - `#/chat/lead` reads "Viewers read the Team chat.";
  - the top bar reads "Lead" ("Open Lead’s dock to read").
- **Refusals,** measured:

  | Person | Sentence |
  |---|---|
  | Nour | "Viewers read here. A Contributor or above changes cards." |
  | Karim on "Partner webinars" | "Join the board to change it." (toast and board-head line) |
  | Karim as a board Observer with Company editing off | "An Admin can make you a member from Share." |
  | Closed board | "This board is closed. Nobody can change it until an Admin reopens it." |

- **The write table:** the unnamed prefix was refused for Nour; treated as personal it saved (red); Karim saved.
- **Notes keep their owner:** the board-membership oracle red is 0 → 2 → 0 here. The notes red wasn't re-run here, because it means editing two files.
- **Bell, Inbox, Numbers, dock and board name** as in Hierarchy above.
- **The twelve homes and three weak homes,** each re-measured with its script (`h1`, `k2`, `link`, `fin`): every line matches NOTES, including the Undo on each change.
- **Lead and the AI board:** every sentence in NOTES' table reproduces through the real Table box, and the Eid board's brief becomes its description.

## Keep

- **One refusal function and a write table that refuses by default.** Build the real product's permission layer this way: one place that knows the rule and the sentence, and no field or action open unless it's named.
- **The oracle that knows owners and boards, proven red first.** Carry it into the real product's end-to-end tests: whole-store snapshots by owner, board membership per change, red with the fault put back.
- **Press-and-hold to drag on touch, with the Move popover kept.**
- **Tiles in the box** (paste, file, link, conversation), with "Put it back as text".
- **Lead naming back what it can't read, with Preview → Apply → Undo on everything.**
- **"Waiting on Omar · Why"** on one line.

## Fix (screen · element · exact change), ordered by cost to the user

1. **Private conversation › + menu › "Link a conversation…" · row list** (`r10-homes.js:104`, `GW.pops.r10LinkPick`). Replace the filter with `c => c.id !== app.s.convo && !c.arch && (GW.ownConvo(c) || c.team)`, so you list your own conversations and the Team chats you may read. The drop handler (`A.r10Link`) applies the same check and refuses with "You can link your own conversations and Team chats."
2. **Kanban › task window (t8) · "Question from Ads Analyst"** (`r10-homes.js`, the `r10-ask` section). Move the section directly under the title, before Status. Give it the waiting colour (orange, as Inbox), and put "Waiting on your answer" on the task card instead of "Stale". Add the question to the Inbox of everyone who may answer it (`GW.inbox` item `kind: 'question'`, `task: 't8'`), with the same chips and Send answer.
3. **Lead's sentence box · relation words** ("made", "created", "added by", "owned by"). Before choosing cards, if one is present and isn't read, answer "Lead can't tell who made a card yet. Say 'Karim's cards' for the cards Karim is on." with no Apply.
4. **Lead's sentence box · two people after "give / assign … to"** ("to Karim and Mona"). Read every person after "to" as the new members (give: replace with both; assign: add both). Never read them as a card filter.
5. **⌘K › People result · go** (`system/shell.js:751`). Replace the toast with `GW.st.open(app, 'members')` and select that member's row (as the member card's "View profile" does in `r6-toasts.js:23`).
6. **Private conversation on a phone · "Lead's work" shelf** (`r7-convo.js` `cpShelf`, ≤ 720 px). Render it collapsed by default as one 44 px row "Lead's work · 2 steps · 1 running" that expands on tap. Keep it open at 1440.
7. **Phone board head · Join board** (`screens.js:286` and `round-10.css`, ≤ 720 px). Show the label "Join board" (not an icon-only 44 px button). Below the head, show the one-line "Join the board to change it." that is hidden today.
8. **Lead's dock as a Viewer · Private / Team toggle.** Open on Team and hide the Private tab for a Company Viewer. The read-only line stays.
9. **Floating box · what floats** (`r6-convo.js:56` `composer-wrap.r7-float`). Keep "Lead's work" and the queue in the page. Float only the tiles, the box and its row (`.composer` plus the hint). The grip and arrow keys stay.
10. **Plan board on a board you can join · comment refusal** (`roles.js` `GW.refusal('comment')`). Route through `GW.editRefusal`'s cases: can join → "Join the board to comment."; Viewer → "Viewers read here. A Contributor or above comments."
11. **Lead's sentence box · date words written as words** (`r10-innov.js` `UNREAD`). Accept number words ("one" to "twelve", "a couple of") in `(in|within) N (days|weeks|months)` and name them back.
12. **Lead's sentence box · "rename A to B and C to D".** Split on "and" between two `X to Y` pairs and preview both renames.
13. **Lead's sentence box · destination list that doesn't exist** ("move it to Review" on "Partner webinars"). Answer "There's no list called 'Review' on this board." in place of the general help line.
14. **Lead in Arabic · «للـ» / «لل»** (`r10-innov.js` `fromArabic`). Read both as "to", like «لـ».
15. **Create a board with AI · stages** (`r10-innov.js` `GW.aiBoard`). Add:
    - "content plan" → Ideas, Drafting, Review, Scheduled, Published;
    - "pipeline" or "sales pipeline" → New, Contacted, Proposal, Won, Lost;
    - "redesign" or "landing page" → Brief, Wireframe, Copy, Build, Live;
    - "giveaway" → Rules, Promotion, Entries, Winner, Results.
    Arabic descriptions get the same matching, through a few nouns («خطة محتوى», «حملة», «إطلاق»).

## Quick wins (5–15 min each)

- Fix 5: one line in `shell.js:751`.
- Fix 1: one filter.
- Fix 8: a default tab for a Viewer.
- Fix 14: two alternatives in one regex.
- **The loaded embed's play glyph:** replace `icon('send', 20)` with a play triangle (`r10-homes.js`, `GW.cpCard`, embed).
- **The diagram card's sentence:** "Nothing loads from mermaid until you ask." → "The preview draws when you ask." (`r10-homes.js` `GW.cpCard`, diagram).
- **Settings › Add-ons › Power-Up admin portal · Delete on a Power-Up in use** (`p.boards > 0`): an inline confirm "Delete 'RS course links'? It comes off 1 board." with Delete and Keep.
- **Early returns** in `askRun` and `askImage` (no card detail), `approve` and `decline` (no Inbox row) and `auPage` (no page). The call part's 12 errors go away.

## Missing (no working home)

The four docs were searched again, line by line. One item has no working home:

| # | Line | Feature | Found |
|---|---|---|---|
| 1 | `FEATURES.md:16` | ⌘K search results › People › open the person | a toast, "{name}’s profile opens in a later round." (`system/shell.js:751`) |

Weak homes (text only), for the build to decide:
- `FEATURES.md:371` "Switch to… (apps grid)", with "You are here" and "Your Workspaces". The only home is the mapping row in `system/data.js:410`, which sends it to the rail. No panel is built; the rail and Work page cover its destinations.
- `PLAN-BOARD-OPTIONS.md:176` "Watch video overview" (Automation) is an honest toast: the help site is outside the prototype (`automation.js:240`). The real product links the video.
- `AGENTS-HERMES.md:312` Theme and Interface language. These are held by BRIEF ("English only, dark only. No language or theme switch anywhere"). The code states it in `shell.js:688`, but no ADR number is shown, unlike the other held rows.

Round 9's 12 Missing items and 3 weak homes all have a working home (measured above). AGENTS-HERMES part 2 shows its ADR on all 11 held rows.

## False claims in NOTES.md "Round 10" (measured)

None found. Every figure I re-measured matches NOTES:
- the md5;
- the four walk runs' state counts and zeros;
- the typing, touch, drag, call, click and board samples and their red runs;
- every A–D feature line, including Shift = 64 px, the swipe that scrolls, the portal's Undo, and the Arabic two-action sentence.

One heading overstates what was measured. **"D. Lead reads what it is told, or says what it can't"** is true for every sentence NOTES lists. "archive every card that Karim made" does neither: it reads "made" as "is on", and offers Apply (Fix 3).

**Not checked here:**
- the other four walk runs (Administrator 1440, Manager at both sizes, Contributor 390);
- the remaining leak ranges (NOTES' totals: 7,304 calls, 6,427 clicks, 749 fields, 40 mouse and 16 touch drags);
- the notes-owner red run (it needs editing two files);
- a real touch device and a screen reader;
- outside services (the video, Open links, the file picker, a real clipboard).
