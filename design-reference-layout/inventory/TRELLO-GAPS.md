# Trello reference vs the built Plan board: what is not built

Read on 2026-12-17.
- Reference: `design-reference-plan-board/` (repo root). `REF` below means its `shared/` folder. Strings are in `REF/i18n.js`, `card-i18n.js`, `views-i18n.js`, `d.js` and `d-auto.js`. Each row gives the line where the reference uses the control, then the line where its words are.
- Code: the lab fork of gtmworks (branch `lab/plan-board-live`, at commit 444f1eb7). `PB` below means `addons/plan-board/` and `PG` means `PB/public/page/`. The host side was checked too: `app/` and `lib/messages/areas/`.
- Method:
  - Every English string of the reference was pulled out: 1,389 keys.
  - Every reference panel function was walked: `P.*`, `D.*` and the render functions.
  - Each control was checked against the 2,419 strings in `PB/messages/*.en.json` and the page code, by grep.
  - gtmworks's own Settings and Team strings were also checked. Something gtmworks itself does (profile, password, roles, colour-blind mode, email notifications, delete account) counts as Built.
  - `MEASURE.md` testids were used to cross-check every screen.

**One thing to know first:** Inbox and Planner were built once and then removed on purpose. The Drawer, Split screen, the foot bar, "Move to the Drawer" and the board's own Personal Settings pages (Labs, Help, Privacy, Switch accounts) went with them.
- The removal is issue #3420 (parent spec #3413), merged as #3496 (commit 71fe12bf, on `origin/main`).
- `PB/contract.mjs:86-93` now redirects their old addresses to Home or to gtmworks Settings.
- They are marked **Missing (by decision)** below.

The rows list only Missing and Partly items. Everything else walked is built; the counts are at the end.

## a/board.html: top bar, board header, lists, card fronts, bottom bar

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Watching eye beside the board name | Missing | REF shell.js:262 (`b.watching` eye; i18n.js:67). Code: board watching is only the menu switch (PG board-menu.js:278). A grep for `you?.watching` finds nothing in the header, only changes.js:333 | Can't see at a glance that they watch this board |
| Unread-notification badge on a card front | Missing | REF board.js:110 (i18n.js:177 `unreadN`); MEASURE 02 `badge-card-notifications-count`. PG lists.js:391-414 builds the badges with no unread one; `grep -i unread lists.js front-parts.js` finds nothing | Can't see which cards have news for them without opening the bell |
| Foot bar: Inbox, Planner, Board, Switch boards | Missing (by decision) | REF shell.js:278-285; MEASURE 01 `panel-nav-*`. Removed by #3420/#3496 (PB contract.mjs:92-93). Switch boards survives as a header button (PG board-switcher.js:19) | No one-click hop between private Inbox, Planner and board |
| List composer's "Create from template…" button: Card templates popover (pick a template card, "Create a new template") | Partly | REF board.js:164, 192, 482-497 (i18n.js:163-165); MEASURE 01 `card-template-list-button`. Code makes a card from a template only from an open template card's Actions (PG card-menu.js:42, card-popovers.js:184); `grep template lists.js list-menu.js` finds only the badge | Has to find and open the template card first; can't start a card from a template where it is being added |
| Member face popover: name, @username, role, View profile, Remove from board | Partly | REF shell.js:591-608. PG board-menu.js:141-142: every face opens About this board; removal lives in Share | Extra steps to see who someone is or to take them off |

## a/list-menu.html, a/composer.html, a/filter.html

Nothing missing. All of these are built:
- List actions: copy, move, move all, sort, pin, watch, colour, the automation shortcuts, the two archives, plus a card limit.
- The composer and the quick card editor (all 11 rows).
- Every filter: keyword, members, status, due, labels, activity, any/exact match, clear all, header count.

## a/header-menus.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Switch accounts dialog: Add another account, Log out of all accounts | Missing | REF shell.js:560, d.js:956-963 (d.js:167). PG menus.js:100-130 has Your profile, Your account, Your cards, Your activity, Theme, Shortcuts and Log out. `switch` redirects to Settings (PB contract.mjs:93). gtmworks has only "Log out of all devices" (lib/messages/areas/settings-account.en.json `accountSignOutAll`) | Can't keep two sign-ins (two emails) side by side |
| Information menu's Help and Privacy links | Partly | REF shell.js:549 (i18n.js:48). PG menus.js:189 has one "More…" link to `/support`, and app/support/route.ts redirects that to the GitHub new-issue page | No help guide or privacy note within reach |
| "Create Workspace" in the member menu, and its wizard (type, description, invite your team) | Partly | REF shell.js:564, d.js:759-792 (d.js:127-131). Code: only on Home's side, for the install owner, and it shows a CLI command (PB pages.mjs:262; workspace.en.json `createWorkspaceSaid`) | Nobody else can make a Workspace (Company) from the board's screens |

## a/board-menu.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Visibility "Organization" (fourth level) | Partly | REF shell.js:611 (i18n.js:88). Code has Private, Company and Public only (board.en.json `visibility*`) | Nothing today: gtmworks has no level above a Company. Listed for completeness |
| Custom Fields "Suggested fields": one-press Platform, Publish date, Priority, Status, Risk, Effort with ready options | Missing | REF shell.js:838 (i18n.js:129-131; options at card.js:328). PG custom-fields.js:163 has "New field" only; no "suggested field" string in messages | Every field built by hand; no starter set for a marketing board |
| A label with no colour ("Remove color") | Missing | REF shell.js:908 (i18n.js:125). PB labels.mjs:9-23: a colour must be one of thirty (`isColour`). Import even paints a colourless label grey (board-import.en.json `importWhyNoColour`) | Can't make a plain, text-only tag |
| Copy board: "Keep templates" | Missing | REF shell.js:1016 (i18n.js:140). PG board-menu.js:498 has Keep cards only | Copying a board without its cards also loses its template cards |

## b/card.html: the open card

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Long description folds behind "Show more / Show less" | Missing | REF card.js:321, 506-509, 690 (card-i18n.js:20). PG description.js has no fold: `grep -i "collapse\|clamp\|expand"` finds nothing | Long briefs push checklists and attachments far down |
| Rich-text toolbar: Text styles menu (Normal, H1–H3), More formatting (strikethrough, code, Clear formatting), Insert menu, Formatting help | Partly | REF card.js:300-301, 657, 693; card-panels.js:672-716 (card-i18n.js:21-26). PG description.js:200-222 is a Markdown textarea with a formatting bar and `/` commands (headings, divider, image, emoji, mention). No Clear formatting and no Formatting help in messages | Edits Markdown, not what they see; no one-press clear; no help card |
| Comment on an attachment (attachment ⋯ › Comment) | Missing | REF card-panels.js:577 (card-i18n.js:34). PG attachments.js:72-76: each row has Make cover, Edit, Delete (and Download) only | Can't start a comment about one file |
| `@card` / `@board` in a comment, to mention every card member or every board member | Missing | REF card.js:573-574 (card-i18n.js:53). PG comments.js:301, 436 resolve mentions to single people or Agents. In PB comments.mjs:14, 33, `@card` and `@board` are links to a card or board, not group mentions | Can't notify the whole card or board team in one go |
| Reaction picker with the full emoji grid | Partly | REF card-panels.js:650-665 (card-i18n.js:54 Quick reactions + Emoji). PG comments.js:24, 263 offer a fixed set of 8 | Only 8 reactions |

## b/card-popovers.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Attach: typing searches recent cards and links ("Search or paste a link", no-match message) | Partly | REF card-panels.js:212-230 (card-i18n.js:85-88). PG attachments.js:118-153 takes a pasted link and shows a fixed Recent list (card-bar.js `drawRecentAttach`) that typing does not filter | A long recent list must be scanned by eye |

## b/card-actions.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| "Move to Inbox", and Move's Inbox tab | Missing (by decision) | REF card-panels.js:408-428 (i18n.js:191; card-i18n.js:106). Removed by #3420 ("Move to the Drawer", "the Drawer tab of Move") | Can't park a card privately, off the board |

## c/views.html (Table, Calendar, Timeline, Dashboard and Map are fully built)

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Views menu's "Workspace views" section (Table and Calendar across boards) | Partly | REF shell.js:586 (i18n.js:65). PG views.js:85-133 lists this board's views only. Company views are reached from Switch to › Workspace (PG menus.js:229) or Home | One more trip to see cards across boards |

## c/inbox-planner.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Inbox: private card list, add card, filter by due, "Email to Inbox" address, archived Inbox cards, drag a card onto a list | Missing (by decision) | REF views-more.js:286-361 (views-i18n.js:71-83). Removed by #3420/#3496; `inbox` and `drawer` redirect to Home (PB contract.mjs:93). The only "inbox" left in code is the live-update queue (PG changes.js:15) | No private capture place; an idea goes on a board or nowhere |
| Planner: connect a calendar, List/Day view, Today and Tomorrow with the cards due, Show weekends, Planner settings | Missing (by decision) | REF views-more.js:362-465 (views-i18n.js:86-96). Removed by #3420; `planner` redirects to Home | No day plan beside the board; due work shows only in Calendar, Timeline and Home's Up next |
| Split screen: Inbox, Planner and Board side by side, "Resize panel", keep at least one open | Missing (by decision) | REF views-more.js:466-497 (views-i18n.js:99). Removed by #3420; `split` redirects to Home | Can't work two panes at once |

## d/boards-home.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Template gallery's ready templates. The reference has ten (Content calendar, Campaign launch, Weekly team meeting, Editorial review, Design requests, Course launch, Sprint board, Lesson plans, Remote team hub, Project tracker) | Partly | REF d.js:295-310, shell.js:480-497 (d.js:60-63; i18n.js:31). Code has one built-in, "Campaign plan" (templates.en.json `builtInCampaignPlan`), plus the Company's own | A new Company starts with a single ready template |

## d/workspace.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Boards page "Sort by" (most or least recently active, A–Z, Z–A) | Missing | REF d.js:504 (d.js:67-68). Home has only the collection filter (pages.en.json `filterBoards`); no "recently active" string | Can't order a long board page |
| Boards page "Search boards" | Missing | REF d.js:507 (d.js:67). Only the header switcher searches (board-menu.en.json `switchSearch`) | Has to use the switcher to find a board |
| Members: Single-board and Multi-board guest tabs | Partly | REF d.js:517 (d.js:72-79). Code has one Guests page that lists each guest's boards (pages.en.json `guestsTitle`, `guestBoardsOf`) | No split by how many boards a guest is on |
| Workspace join requests | Missing | REF d.js:517 (d.js:73, 79-80). Join requests exist per board only (PG sharing.js) | Nobody can ask to join the Company |
| Invite to Workspace by email with a message | Partly | REF d.js:740-758 (d.js:87-88). gtmworks makes a one-person invite link to copy (lib/messages/areas/invite-link.en.json `inviteLinkMake`). Board Share does invite by email | No invitation email carrying a note |
| Member "Last active" date | Missing | REF d.js:523 (d.js:75). Not in team.en.json | Can't spot idle members |
| "Boards (n)" per member, opening their boards | Partly | REF d.js:76, 80. Only guests show their boards (pages.en.json `guestBoardsOf`) | Can't see which boards a Member is on |
| Leave Workspace | Missing | REF d.js:83-84. Code has only Delete account, which leaves every Company (settings-account.en.json `accountDelete`) | Can't leave one Company and keep the account |
| Deactivate a member | Missing | REF d.js:86, 689. team.en.json has role change and remove only | Can't freeze someone but keep their place |
| Workspace details: short name, website, description, logo | Missing | REF d.js:550-556 (d.js:90-91). Host has Company name only (`settingsCompanyName`) | The Company shows no description or website |
| Workspace visibility (Private / Public) | Missing | REF d.js:560 (d.js:92-95) | Little today: Companies are private |
| Slack workspace linking | Partly | REF d.js:562 (d.js:96-97). Slack exists only as an outside Power-Up through Connect (power-ups.en.json `powerUpsOutsideSlack`) | No Company-wide Slack link |
| Membership restricted to an email domain | Missing | REF d.js:545, 726 (d.js:98-99, 107) | Can't limit who joins by domain |
| Board creation restrictions (public, Company or private; any member, admins only or nobody) | Missing | REF d.js:546 (d.js:100-107). Fixed by Role in code: PB store/access.mjs:50 `mayMakeBoards` | Can't stop Members making public boards |
| Board deletion restrictions | Missing | REF d.js:547 (d.js:102-103). Fixed: a board's Admins delete it | Can't decide who may delete boards |
| Restrict sharing boards with guests | Missing | REF d.js:548, 730 (d.js:105, 108) | Can't forbid inviting outsiders to boards |
| Delete Workspace | Missing | REF d.js:563 (d.js:108-110) | Nothing for a self-host; deletion stays with the install owner |
| Workspace-wide AI on/off | Partly | REF d.js:559 (d.js:111-112). Code has a per-person "Use AI features" (settings-account.en.json `accountAiActs`) | An admin can't turn AI off for every board |
| Export "Include attachments" | Missing | REF d.js:567 (d.js:117). PB export.mjs:7, 56 counts attachments but does not include the files | The export lacks the files themselves |

## d/automation.html

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Email reports: send a snapshot, due soon, my cards or overdue report every day, week or month to me or to all board members | Partly | REF d-auto.js:278-287, 382-390 (d-auto.js:29-33). In code a report is a card that a scheduled rule or a board button writes at the top of a list (PG reports.js:9-20; automation.en.json `reportList`) | Reports never reach anyone's email; people must open the board |

## d/power-ups.html

Nothing missing. The directory, categories, search, detail page, Add/Remove, every setting and Disable are built.

## d/account.html, and the shortcuts dialog

| Item | Status | Evidence | What a person loses |
| --- | --- | --- | --- |
| Reduce motion | Missing | REF d.js:875 (d.js:144). No setting; `prefers-reduced-motion` appears only in PB public/acts.css and dictation.css | No switch to calm the page |
| Suggestions on/off ("Show suggested actions") | Missing | REF d.js:877 (d.js:145). Automation suggestions always show | Can't hide suggestions |
| Marketing emails | Missing | REF d.js:878 (d.js:146) | Nothing for a self-host |
| Cookie settings | Missing | REF d.js:879 (d.js:146-147) | Nothing for a self-host |
| API tokens and webhooks; Power-Up admin portal | Missing | REF d.js:803, 921 (d.js:149). gtmworks lists authorized assistants with Revoke (settings-assistants.en.json), but the Plan board has no token or webhook page | Developers can't script the board or receive its events |
| Labs (early features) | Missing | REF d.js:804 (d.js:150). Removed by #3420 (PB contract.mjs:92 `labs`→account) | No early-feature opt-in |
| Help page: Getting started guide, Shortcuts, Contact support form | Partly | REF d.js:159-161, 810, 922. Shortcuts are in Settings and the "?" dialog. Contact goes to GitHub issues (app/support/route.ts) | No in-product guide or support message |
| Privacy page | Missing | REF d.js:161-163, 811. Removed by #3420 (PB contract.mjs:93 `privacy`→account) | No plain statement of who sees what |

The shortcuts dialog is fully built: all 32 rows of the reference, the "Shortcuts enabled" switch, and an extra row for label numbers 1–9 and 0 (PB shortcuts.mjs). Every key is wired in PG shortcuts.js, board.js and card-keys.js.

## Seen in MEASURE.md, skipped by the reference on purpose (not counted)

These are Trello-only:
- "Create Jira work item" (16-card-actions, `card-back-create-jira-work-item-button`)
- "Try Premium free" and "Try it free" (02, 19)
- The announcement flag (01)
- "{n} remaining", the board limit (d.js:52)

## Counts

515 controls, settings and behaviours were walked.

| Page | Walked | Built | Partly | Missing |
| --- | --- | --- | --- | --- |
| a/board | 49 | 44 | 2 | 3 |
| a/list-menu | 13 | 13 | 0 | 0 |
| a/composer and quick editor | 15 | 15 | 0 | 0 |
| a/filter | 12 | 12 | 0 | 0 |
| a/header-menus | 32 | 29 | 2 | 1 |
| a/board-menu | 46 | 42 | 1 | 3 |
| b/card | 56 | 51 | 2 | 3 |
| b/card-popovers | 42 | 41 | 1 | 0 |
| b/card-actions | 21 | 20 | 0 | 1 |
| c/views menu | 8 | 7 | 1 | 0 |
| c/table, calendar, timeline, dashboard, map | 42 | 42 | 0 | 0 |
| c/inbox-planner (with Switch boards) | 10 | 7 | 0 | 3 |
| d/boards-home | 18 | 17 | 1 | 0 |
| d/workspace | 37 | 18 | 5 | 14 |
| d/automation | 32 | 31 | 1 | 0 |
| d/power-ups | 16 | 16 | 0 | 0 |
| d/account | 33 | 25 | 1 | 7 |
| Shortcuts dialog | 33 | 33 | 0 | 0 |
| **Total** | **515** | **463** | **17** | **35** |

Of the 35 Missing, 6 are gone by decision (#3420):
- the foot bar
- Inbox
- Planner
- Split screen
- Move to Inbox
- Labs

Privacy, Help and Switch accounts were removed by the same ticket and now redirect.

## gtmworks additions: in the code, not in the reference

These go beyond the reference:
- **Agents and AI:**
  - AI card acts: Summarise, and "Make a card from an image".
  - Agents in `@` mentions, with their replies and "Open the Run".
  - A rule action "Mention an Agent".
  - Create board with AI shows the proposed board to review before it is made.
- **Voice:** dictation in the description and in comments.
- **Cards:**
  - Merge cards.
  - Per-card stickers: nudge, rotate, upload your own.
  - Separator, link and board cards on fronts.
  - A mirror card has its own reduced window.
- **Board import:** import a board from a Trello JSON export, matching each person.
- **Search:**
  - Saved searches.
  - Many more search words (`has:`, `created:`, `edited:`, `is:`, `sort:`, `-` to exclude, quotes).
  - Sort and board picker on the Search page.
- **Administrator pages:** reported content, Automation feedback, the Guests page.
- **Working on the board:**
  - A real bulk-actions bar for selected cards: move, copy, complete, archive, labels.
  - Right-click menus.
  - Touch press-and-hold drag.
  - Undo/redo with a "Press Z to undo" flag.
  - Number keys toggle labels, and shortcuts work on an Arabic keyboard layout.
- **Live updates:** Live, Reconnecting and Disconnected states.
- **Notifications:**
  - A type filter.
  - Mark read or unread per item, and mark all of a card read.
  - Phone push notifications.
- **Lists and rules:**
  - "Archive completed cards…" in the list menu.
  - Rules on working days, and sorting by a Custom Field or by time in list.
  - A per-board calendar link in the board menu.
- **Places and photos:** a real place search and press-the-map location, and Unsplash photo search for backgrounds and covers.
