I've built the inventory below from the source only. Nothing was run or edited.

**Paths:** to keep each line short, file references are relative to the lab fork of gtmworks (branch `lab/plan-board-live`, at commit 444f1eb7). Plan board files under `addons/plan-board/public/page/` are cited by file name alone. Labels are the English wording, taken from `lib/messages/areas/*.en.json` and `addons/plan-board/messages/*.en.json`.

**Two things to know before checking against it:**
- **No `app/c/[slug]/work/kanban` folder exists.** The Kanban board is the `work/kanban` section of `app/c/[slug]/[[...section]]/page.tsx`, drawn by `board.tsx` in that folder.
- **The latest commit changed the Plan board's top bar.** Commit 444f1eb ("integrate board controls into the GTMWORKS workspace in the private lab") renamed the logo from "gtmworks" to "Plan board". It also added the settings gear, which now opens gtmworks Settings › Plan board.

---

# 1. Main sidebar (`app/shell.tsx`)

## Top
- Company switcher ("Choose company") — dropdown of your companies; opens the same page in the chosen company (a chat opens that company's Home) — shell.tsx:134 → components/paperclip/SidebarCompanyMenu.tsx:10-12
- Search button — opens the search box (Ctrl/⌘ K) — command-search.tsx:36-38
  - Search box contents: input "Search Conversations, views, actions, settings", Recent list, grouped results (Conversations, Messages, Views, Actions, Apps, Roles, Settings), "Ask {agent} about …", Clear search, Esc/Cancel, key legend — command-search.tsx:204-247
- New chat (compose icon) — opens `/c/<slug>/chat` — shell.tsx:138
- "N" key — opens a new chat with the box focused; only for people who can write — new-chat-key.tsx; shell.tsx:141

## Navigation entries
The list itself is defined in lib/navigation.ts:12-13.
- Chats — opens Lead's Team chat — shell.tsx:144
- Kanban board — opens work/kanban — shell.tsx:143-146
- Inbox count pill — beside Kanban board; shows the number of things waiting on you, pops when the number rises, opens /approvals; in lab mode it also shows the word "Inbox" — approvals-count-pill.tsx:54; shell.tsx:145
- Recurring tasks (Routines) — opens Settings › Routines; hidden for roles without access — navigation.ts:12-13
- Numbers — navigation.ts:12
- Activity log — navigation.ts:12
- Company knowledge — opens Settings › Company knowledge; role-gated — navigation.ts:12-13
- Add-on entries — "Plan board" (calendar icon) while the Add-on is on — shell.tsx:151-153; lib/addons.mjs:12

## Agents section
- Section heading "Agents" plus fold chevron ("Fold/Open Agents") — sidebar-chats.tsx:398; sidebar-view.tsx:141-145
- Agent face tile (Team) — opens that Agent's Team chat. The tile can carry:
  - its state, read out in the tile's name
  - "Main" badge
  - "New" badge (for an Agent made at your request, until you open it)
  - unread dot ("New messages")
  - lab-only "Team" tag
  - sidebar-chats.tsx:400-405; sidebar-live.tsx:171-175
- Pen on the face (Private) — "New private conversation with {Agent}"; appears on hover or focus, writers only; lab-only "Private" tag — new-private-chat-link.tsx:10; sidebar-chats.tsx:406
- "New agent" tile — Owner only; opens `chat?new=agent` — sidebar-chats.tsx:409

## Projects section (writers only)
- Heading "Projects", fold chevron, "+" (Open a folder as a project), and View options for Projects — sidebar-projects.tsx:65-69
  - View options: Sort by Last activity, Name, or By hand ("Drag a project, or move it from its menu"); Filter by Agent; Customize the sidebar…; Reset view — sidebar-projects.tsx:99-102
- Project row — shows its mark, name and conversation count; pressing it folds or opens it; shows an unread dot when folded; has a "hidden" mark — sidebar-projects.tsx:140
- Project ⋯ menu ("More: {project}") — sidebar-projects.tsx:145-154. Items:
  - New Conversation in this project
  - Rename (in place; Enter saves, Esc cancels)
  - Move up / Move down (shown when sorting by hand)
  - Colour (8 colours)
  - The idea (IDEA.md)
  - Hide / Show in the list
  - Delete project (confirm dialog, then a toast with Undo)
- Conversations inside a project — same row and menu as the flat list; "Older ones are in All conversations" — sidebar-projects.tsx:157-159
- "Hidden · N" group — sidebar-projects.tsx:171
- Folder picker dialog — "Whose work folder", "Where you are", Folders list, "Open as a project", Close — sidebar-projects.tsx:288-311

## Conversations section
- "All conversations" row — opens the Conversations list page — shell.tsx:160
- Heading "Conversations" — recent-chats.tsx:112-119. It holds:
  - fold chevron
  - unread count (dot and number)
  - "Mark all as read" (toast with Undo)
  - View options for Conversations:
    - Sort: Last activity, Created, Name
    - Group: By day, By Agent, By project, None
    - Filter: Unread only, plus one checkbox per Agent
    - Customize the sidebar…
    - Reset view
    - recent-chats.tsx:105-111
- Filter notice — "Filtered · N hidden"; one press clears the filter — recent-chats.tsx:121; sidebar-view.tsx:148-154
- Groups — Pinned (pin icon), Today, Yesterday, Earlier, or Agent/project groups depending on the view — recent-chats.tsx:130-135
- Conversation row — link with title, time (or "tasks done" note), unread dot, semibold when unread — recent-chats.tsx:179-184
- Row ⋯ menu ("More: {title}") — recent-chats.tsx:185-192; conversation-address.ts:16-17. Items:
  - Pin ("Keep it at the top of the list") / Unpin
  - Mark as read / Mark as unread
  - Rename (dialog with Name field, Cancel, Save)
  - Open in a new tab
  - Copy link
  - Archive
  - Pin, read and archive changes show a toast with Undo

## Foot
- Update ready / What's new item (install owner only) — opens the Updates window: release text, server command, "Hide until the next version", Reload — update-ready.tsx:125-166
- More ("More sections") — expands a list — sidebar-foot.tsx:310-317; lib/sidebar.mjs:65. Rows:
  - Home
  - Skills
  - Library
  - Approvals
  - Usage (Settings, last 30 days)
  - Agents
  - Customize the sidebar
- Connect apps — opens the apps sheet and shows a connected/waiting/attention count — apps-sheet.tsx:102-103
  - Sheet contents: category chips, search and clear, each app's Connect/Manage button, app detail (Back, keys/token fields with Replace, env fields, "Who uses it" per-agent switches and Sign in/Reconnect, agent picker, Disconnect/Remove with confirm, Connect/Retry, Cancel), Close — settings-apps-client.tsx:49-568
- Person row (face, name, role) — opens Settings › Your profile — sidebar-foot.tsx:287
- Settings gear — opens Settings — sidebar-foot.tsx:295

## Customize the sidebar dialog
Location: sidebar-view.tsx:215-266.
- Per section (Add-ons, Agents, Projects, Conversations): Show checkbox, drag grip, Move up, Move down
- More: show/hide only ("Always at the foot")
- More and Conversations cannot both be hidden
- Reset view, Done, Close (X)

## Frame and mobile
- Mobile menu button — "Open menu, N unread" with a dot; opens the sidebar drawer — frame.tsx:153
- Scrim — tapping it closes the drawer — frame.tsx:118
- Lab only: "Compare layouts" toggle (Original ⇄ Agent first) — frame.tsx:113-114
- Page top bar — title or breadcrumb, plus page-specific actions (Skills page: Add a skill) — frame.tsx:150-156

---

# 2. Chat pages

## 2a. Private conversation (`/conversations/[id]`; conversation/view.tsx)

### Head
- Title pill (agent face with live state, title) — toggles the Details panel ("{title} · Details: {Agent}") — agent-details.tsx:44-49; conversation/head.tsx:57
- Project title before the title, when the conversation is in a project — projects.tsx:123
- Project corner — "Folder:" path and "The idea (IDEA.md)" button — projects.tsx:151-157
  - Idea window: Generate idea, Write it yourself, editor with saved state, Replace this idea? (Keep / Replace it), Generate again, Close — projects.tsx:219-241
- Wake-word ear — turns "hey hermes" listening on or off and shows its status — wake-word.tsx:26
- Conversation ⋯ menu ("More: this conversation") — conversation/head.tsx:69-82. Items:
  - Rename the conversation
  - Archive the conversation / Restore the conversation
  - Export the conversation
  - Copy session ID
  - Delete the conversation (confirm: "Delete for good")

### Transcript
- "This chat is just between you and {Agent}" line (companies with a team) — conversation/transcript.tsx:587; private-line.tsx:7
- Prompt rail ("Your prompts", prompt N of M) and "Scroll to bottom" button with new-message count — conversation-moves.tsx:181-225
- Under each reply (conversation/reply-row.tsx:30-36):
  - Copy / Copy full response — message-actions.tsx:43-53
  - Regenerate (latest reply only) — conversation/rerun.tsx:86
  - Read aloud / Stop — read-aloud.tsx:136-139
  - React (Good, Not right, Love it, Done, Looking, Idea) — message-reactions.tsx:16-77
  - ⋯ → Branch into a new Conversation (confirm dialog) — conversation-branch.tsx:82-93
- Your own messages: Edit, Rerun from this prompt, Cancel — conversation/rerun.tsx:90-132
- In-transcript cards:
  - Approval request: Allow once, For the rest of this conversation, Always allow, Don't allow — permission-card.tsx:26
  - Question: pick letters, Send picks, Skip / Answer it, Confirm and continue — question-card.tsx:119-124; question-parts-card.tsx:75-81
  - Artifact / diagram / embed: Open, Close, Load video / Load preview, Show all — reply-cards.tsx:67-230
  - "Routine created … See it in details" — conversation/card-lines.tsx:25-28
  - "Task made … Open the task" — conversation/card-lines.tsx:37-38
  - App sign-in card ("Sign in") — conversation/card-lines.tsx:80-81
  - Rate limit: "Retry when it resets" / Cancel — conversation/notes.tsx:63-87
  - Stopped: "Try again" — conversation/notes.tsx:19
  - Not sent: "Send again" — conversation/unsent.tsx:12
  - Branched from: "Open the original" — conversation/reply-row.tsx:60
  - Sub-agent: "Show the last 3 lines" — turn-cards.tsx:55

### Above the box
- Archived line ("Writing in it brings it back") — conversation/chat-composer.tsx:28
- Read-aloud bar — read-aloud.tsx:151-166
- Agent's work shelf — conversation/shelf.tsx:133-240. It holds:
  - Show / Hide {Agent}'s work
  - Goal (Pause, Resume, Clear with confirm, Try again)
  - To-do list
  - Background processes (Stop, Dismiss)
- Queue panel ("Queued messages") — per row: Steer with this, Send next, Edit, Delete (Undo); Resume when paused — conversation/queue.tsx:36-84
- Floating box — "Float the box", "Move the box" (grip), "Dock"; arrow keys move it, Esc docks it — floating-box.tsx:159-170

### Composer row (conversation-composer.tsx)
- "+" button ("More: attach, add a link, connect apps, call someone, commands") — conversation-composer.tsx:1120-1151. Menu items:
  - Attach a file ("Up to N files, 20 MB each") — :1145
  - Add a link (opens a link field with Add and Cancel) — :1147; composer-attachments.tsx:174-179
  - Connect apps (shows N connected/waiting/attention, and "Connect a new tool to an agent") — plus-menu-apps.tsx:18-20
  - Call an agent: one row per Agent, inserts @Name — :1150
  - Commands: one row per slash command — :1151
  - Read replies aloud (switch) — read-aloud.tsx:240
- Message text box ("Write to {Agent}…") — conversation-composer.tsx:995
  - Typing "/" opens Commands and Skills; "@" opens references (files, folders, links, images, tools); "?" in an empty box opens Quick help — :249-254; conversation/quick-help.tsx:20-39
- Voice dictation mic — hold and talk, or click once; Ctrl/⌘+Shift+Space; Esc cancels; shows "Soon" when no provider — composer-mic.tsx:346-366; conversation-composer.tsx:1000
- Live voice ("Talk with {Agent}") — opens the live panel with Stop listening and send, Mute/Unmute, End, and a thinking sound — live-voice.tsx:438-464
- Stop {Agent} (while a reply runs) — conversation-composer.tsx:1004
- Steer ("Steer {Agent}…, Ctrl+Enter") — conversation-composer.tsx:1005
- Send, morphing to Stop or Save (when editing) — conversation-composer.tsx:1006-1007
- Chips and tiles:
  - Skill chip with remove — :977-978
  - Reference chip (hover card, Open, Remove) — :1031-1037
  - Attachment tiles (Preview, Remove, Put it back as text, Open link) — composer-attachments.tsx:84-154
  - Linked-conversation tile (drag a conversation in; Open the conversation) — conversation/linked-chat.tsx:76-104
- Restored-draft line with Undo; "Attach a file" for files that were lost — conversation-composer.tsx:966-968
- "Remove {command}" / remove files when a command clashes with attachments — conversation-composer.tsx:974-975
- "Try again" after a failed send; "Add a link to it instead" — conversation-composer.tsx:1012-1013
- Usage line ("N tokens used (in, out)") — conversation/composer.tsx:318

## 2b. New chat page (`/chat[/agent]`; c/[slug]/chat/[[...agent]]/agent-chat.tsx)
- Head pill "New chat" or "New Conversation in {project}", with the details toggle — agent-chat.tsx:128
- Empty state: "What should we work on today?", agent picker chips ("Pick an agent"), and suggestion chips:
  - New SEO article
  - Make a new agent
  - Who is waiting on what?
  - Tell me what you can do
  - Start with a first job
  - agent-empty-chat.tsx:45-75
- No-model notice with "Connect one in Providers" — agent-chat.tsx:135-136
- New-agent hint with "or pick a ready-made one" (ready-made gallery) — agent-chat.tsx:137-140
- "Continue from Claude Code or Codex" — opens an import dialog: It came from (Claude Code / Codex), Session file, Cancel/Import — conversation-import.tsx:28-78; agent-chat.tsx:~141
- Composer — same as 2a, with a mention of ready-made roles — agent-chat.tsx:142
- Details panel — agent-chat.tsx:160

## 2c. Team chat (`/team/[agent]`; c/[slug]/team/[agent]/team-chat.tsx)
How it differs from a private chat:
- Head pill reads "Team chat with {Agent}" and has no details panel — team-chat.tsx:288
- A pen beside the pill starts a private conversation — team-chat.tsx:288
- Line: "Everyone who works with {Agent} reads this chat." — team-chat.tsx:291
- "Load earlier messages" — team-chat.tsx:298
- Messages are labelled "Answered by {Agent}" and show the member who wrote them — conversation/turns.tsx:274, 355
- Composer: Attach (any file); no Add a link (`links={false}`); voice dictation; Stop. No conversation ⋯ menu, queue, shelf, usage line or floating box — team-chat.tsx:306
- Lab-only starter buttons: Set priorities, Plan a campaign, Review a draft — team-chat.tsx:294-317
- View-only line for viewers — team-chat.tsx:307

## 2d. Details panel (`app/agent-details.tsx`)
- Top: gear "Settings for {Agent}" (opens Settings › Agents › this Agent) and Close details (X); Esc closes the overlay — agent-details.tsx:76-80, 122
- Face (72px) — for the Owner, opens "Change {Agent}'s look": choices, "Reset to automatic", "All of the Agent's settings", Close — agent-look-window.tsx:91-140
- Name, "Main" badge, role text and state — agent-details.tsx:124-127
- Tabs Activity, Tasks, Files, Memory, Log (arrow keys switch tabs) — agent-details.tsx:51, 129-130

### Activity tab
- Agent's screen — Wake it, Watch, Take control (permission: Allow for this session / Cancel), Done, Close the screen — agent-screen.tsx:122-238
- Latest activity list — agent-details-tabs.tsx:22; agent-activity.tsx
- Connected tools — Manage/Done; per tool Connect, Disconnect, Sign in — connected-tools.tsx:95-124
- Routines — Add (sentence, then schedule picker), "Try writing" example. Each row: Run now, Last result, Edit, Change time, Send the result to the team chat, Delete — agent-routines.tsx:96-116; settings-routines.tsx:170
- Standing permissions — Revoke — standing-permissions.tsx:41-48

### Other tabs
- Tasks — the agent's tasks "On the board", "Open the board" — agent-board-tasks.tsx:24
- Files:
  - Library: Add/upload, New folder (Make folder), Download, Delete — agent-library.tsx:192-279
  - Conversation files: Open — agent-details-parts.tsx:83-92
- Memory — Search memory, Reset memory (confirm), per note Edit (Save) and Forget this (Undo), "Open company knowledge" — agent-memory.tsx:156-199
- Log — the entries, plus "Open the activity log" — agent-details-tabs.tsx:32

---

# 3. Other pages

## Inbox / Waiting on you (`/approvals`)
Location: c/[slug]/[[...section]]/waiting.tsx.
- Heading "Waiting on you"; status lines; "Nothing waiting on you" — waiting.tsx:52-58
- Task tiles waiting on you — open the Task window over the page — waiting-rows.tsx:23
- Request rows (person or agent face, time, text) — open the chat at that card — waiting-rows.tsx:36-44
- "Agent can't start" card with a way to Providers — agent-key-wait-card.tsx:14-17
- Task window and archive confirm — waiting.tsx:62-64

## Numbers (`/numbers`)
- Period selector: Last 7 days / Last 30 days — numbers-client.tsx:68-70
- Figure cards (Leads per day, By channel) with source and period — page.tsx:83-88; parts.tsx:16-35
- "See your apps" link — parts.tsx:35
- Waiting on you rows — numbers-board.tsx:34-47
- "The Agents' work" stats, with a "See usage" link — numbers-board.tsx:75-85
- "What the agents did this week" — numbers-board.tsx:145

## Activity log (`/log`)
- Filters:
  - Who: Everyone, People, Agents, Everything about an agent, gtmworks (automatic) — log-client.tsx:113-122
  - Kind: Every kind, … — log-client.tsx:124-126
  - Period: All time, Today, Last 7 days, Last 30 days, Chosen range (From / To) — log-client.tsx:129-140
  - Show everything — log-client.tsx:143
- Pages: "Back to the newest", "Older entries" — log/page.tsx:62-65

## All conversations (`/conversations`; c/[slug]/conversations/all-conversations.tsx)
- Toolbar — all-conversations.tsx:233-241; conversation-list-tools.tsx:20-136
  - Segment: Current / Archived / Both (with counts)
  - Search conversations
  - Filter: Status (Running, Waiting on you, Idle) and Agent; Clear filters
  - Sort: Updated, Created, Tokens used
  - Select several conversations
- Filter chips ("Remove the filter") — all-conversations.tsx:243
- Selection bar — N selected, Select all shown, Cancel, Archive/Restore selected — all-conversations.tsx:244-249
- Row — face, title, line, time; Archive/Restore button; ⋯ menu with Export, Open in new tab, Copy link, Delete — all-conversations.tsx:211-224
- Show more — all-conversations.tsx:255

## Kanban board (`/work/kanban`; c/[slug]/[[...section]]/board.tsx)

### Toolbar
Location: board.tsx:259-281.
- "Work for a Member goes on the Plan board" link (when the Add-on is on) — board.tsx:261
- Filters: Assignee, Business line, Clear filters — board-filters.tsx:96-116
- Board switcher ("Boards") — board-switcher.tsx:131-179. It offers:
  - New board (name, address)
  - Import board (.tar.gz)
  - Rename board, Export board, Delete board (confirm)
- "?" — Kanban board documentation (new tab) — board.tsx:266
- Mobile filter menu — Archived, Lanes by profile, Refresh, Nudge dispatcher, Clear — board-filters.tsx:135-140
- Read-only note for viewers — board.tsx:269
- Search tasks / Search archived tasks — board.tsx:270-271
- "Show archived" checkbox with count — board.tsx:274
- "Lanes by profile" checkbox — board.tsx:275
- Refresh — board.tsx:276
- Nudge dispatcher (writers) — board.tsx:277
- Orchestration settings gear (admin) — board.tsx:278
  - Dialog: Orchestrator Agent, Default Agent, Break up new triage tasks automatically, Promote children, per-agent description with Generate, Save, Read again, Close — board-orchestration.tsx:119-158
- Column pager — BoardPager; components/paperclip/KanbanBoard.tsx:215
- New task — board.tsx:280

### New task form
Location: new-card.tsx:155-214.
- Title (rough idea in triage), Agent/Specifier, Priority, Skills
- Workspace (Temporary / Git worktree / Folder, with Path)
- Parent task, Goal mode with max turns, Business line
- Add task, Cancel, Close

### Bulk bar
Location: board-bulk.tsx:137-173.
- N selected
- Move → {column}
- Block, Unblock
- Complete (with optional summary)
- Archive, Delete (reviewer)
- Priority with Set priority
- Give to an Agent ("— give to —"), Reclaim first, Apply
- Select all visible, Clear
- Undo toast

### Columns
- Column head: name, count, select-all checkbox, "Archive all" (Done column only), "+" Create task in column — board.tsx:300-307
- Running column in lanes mode: one lane per Agent — board.tsx:308
- Trash drop zone (reviewer) — board.tsx:298
- Empty states; "Talk to {main agent}" on an empty board — board.tsx:294
- Attention strip — Open, Hide, Show — board-attention.tsx:34-44

### Task tile
Location: board-card.tsx:21-107.
- Shows: selection checkbox, status symbol, title, assignee or "Needs assignee", priority badge, progress, age, stale marker, "Waiting on …", business line, warnings
- Drag, or Shift+←/→, moves it between columns — board.tsx:240

### Right-click task menu
Location: board-menu.tsx:54-118.
- Single task: Specify, Decompose, → column, Block, Unblock, Complete, Archive, Delete
- Several tasks: the same actions plus Set priority…, Give to an Agent…

### Task window (?card=)
Location: card-window.tsx and related files.
- Close — card-window.tsx:359
- Rename the title — card-window-edit.tsx:133-143
- Status, Priority, Model, Business line, Assignee fields — card-window-edit.tsx:59-374; card-window.tsx:210
- Description: Edit / Add (Ctrl+Enter saves), to-do checkboxes, Show more/less — card-window-edit.tsx:190-207; card-description.tsx:68-90
- Waits for / Children: Add, Remove — card-window-edit.tsx:218-240
- Files: Add files, Open, Download, Remove — card-files.tsx:36-102
- Actions: Specify, Decompose, → column, Block, Unblock, Complete (summary), Archive or Restore, Delete — card-window-actions.tsx:80-98
- Review: Pass, or Send back (with reason) — card-review.tsx:69-77
- Talk:
  - Write a comment and Post
  - Answer a question ("Send answer")
  - Continue after a failure
  - Start/Stop {Agent}
  - card-talk.tsx:61-149
- Recovery:
  - Reassign to an Agent, Reclaim
  - Warnings: Show/Hide
  - End run (confirm)
  - Notify home channels
  - card-window-recovery.tsx:51-132
- Tabs Comments / Activity / Runs; Worker log with refresh; Description, Result, Child results — card-window.tsx:136-143, 315-387

---

# 4. Plan board add-on (iframe at /c/[slug]/plan)

## Host frame
- gtmworks page title "Plan board" — app/c/[slug]/plan/[[...path]]/page.tsx:66
- The frame redirects the add-on's settings gear into gtmworks Settings (it keeps the board mounted behind) — plan-frame.tsx:49-61

## Plan board top bar
Location: addons/plan-board/pages.mjs:88-107.
- Switch to… (apps grid) — opens a panel — menus.js:221-233. Panel items:
  - Plan board ("You are here")
  - Boards
  - Workspace (views)
  - Automation (on a board)
  - Power-Ups (on a board)
  - Account
  - gtmworks
  - Marked **[global-dup]**: overlaps the gtmworks sidebar's Plan board entry, its Settings › Your account, and navigation back to gtmworks
- Logo "Plan board" — goes to "All Plan boards" (the add-on's Home) — pages.mjs:90 — **[global-dup]** (the sidebar's Plan board entry opens the same Home)
- Search box "Search cards and boards" — pages.mjs:58-60; search.js:89-226
  - Suggestions: Recent boards, Recent cards, Advanced search, See all results; option to show closed/archived — search.js
  - Marked **[global-dup]** in part: gtmworks has its own Ctrl K search box, but that searches conversations, views, actions and settings, not cards
- Create — opens a panel — menus.js:162-166. Items:
  - Create board with AI (the main agent proposes a board)
  - Create board
  - Start with a template
- Plan board settings gear (not shown to guests) — opens gtmworks Settings › Plan board — pages.mjs:92 — **[global-dup]** (the gtmworks Settings overlay already has this section)
- What's new — reads gtmworks's own /api/whats-new — menus.js:194-218 — **[global-dup]** (gtmworks has What's new in its sidebar Updates item and in Settings › About)
- Notifications bell with unread count — pages.mjs:92-105; bell.js — **[global-dup] (partial)**: gtmworks shows an Inbox count and unread dots, not a bell. Panel contents:
  - Only show unread
  - Show: type filter
  - Mark all as read
  - Desktop/phone notifications on or off
  - Email notifications section
  - Per notification Mark read / Mark unread; Mark all of a card read
  - Show more
  - Close
- Information menu ("Open information menu") — menus.js:177-191. Items:
  - Tip, with "Get a new tip"
  - Keyboard shortcuts
  - Templates
  - More… (/support)
- Member menu ("Open member menu") — menus.js:103-127. Items:
  - Name and @username
  - Your profile — **[global-dup]** (sidebar person row)
  - Your account — **[global-dup]** (Settings › Your account)
  - Your cards
  - Your activity
  - Theme (Light / Dark / System) — **[global-dup]** (Settings › Your account holds theme; account-choices-view.tsx)
  - Keyboard shortcuts
  - Log out — **[global-dup]** (Settings › Your account sign-out, settings-account-parts.tsx:96-108)
- Plan board Home also links to gtmworks Members and Settings (in its side nav and its buttons) — **[global-dup]** — pages.mjs:254-263 (homePage)

## Board header row
Header order: name, star, Views, role text, then the tools, then the Live indicator.
- "All Plan boards" back link (not shown to visitors) — pages.mjs:322
- Board name — press to rename in place (Enter saves, Esc cancels) — board-menu.js:93-123
- Star / Unstar this board — board-switcher.js:11; board-menu.js:153-156
- Views button — menu of Board, Table, Calendar, Timeline, Dashboard, Map; each non-board view has Close view — views.js:24-29, 84-133
- Role text ("Your role on this board: …", public read-only, or not on board) — pages.mjs:319-322
- Members facepile — up to 5 faces then +N; opens About this board — board-menu.js:136-143
- Filter ("Filter cards (F)", with count when on) — filter.js:50-215. Panel controls:
  - Keyword
  - Cards assigned to me
  - Members, with search
  - Card status
  - Due date: No dates, Overdue, next day/week/month
  - Labels, with search
  - Activity periods
  - Any match / Exact match
  - Collapse lists with no matching cards
  - Clear all
  - Close
- Visibility (admin button with menu Private / Company / Public, or plain text for others) — sharing.js:37-42
- Share — dialog: name or email, Role, Share, Invite as a Guest, guest link (Copy), Invite link (Create / Copy / Delete), Board members and Join requests tabs (Approve / Decline), per-member Role, Remove from board, Leave board — sharing.js:66, 133-264
- Ask to join (non-members) — sharing.js:72
- Join board (member by company editing) — board-menu.js:127-158
- Board buttons (custom automation buttons) — buttons.js:162-198
- Power-Ups — popover: Featured, Made by gtmworks, Enabled, Custom, Categories, Search, Add/Remove, per-power-up settings (aging mode, votes from, hide vote counts, calendar link), Disable, Connect apps — features.js:155-345
- Automation — panel with side menu:
  - Rules, Scheduled, Due date
  - Card buttons, Board buttons
  - View apps
  - Suggestions, Reports, Activity
  - Create automation / Create button, rule editor
  - automation.js:389-497
- Boards switcher (▦) — Search your boards, Starred boards, Recent boards, Your Workspaces, Current board, per-board star, All Plan boards, Make a board — board-switcher.js:12-103
- ⋯ board menu — board-menu.js:133, 229-287 (items listed below)
- Live indicator — Live, Reconnecting…, or Disconnected — pages.mjs:323; live.js:12
- Closed-board banner — Reopen board, Delete board — board-menu.js:162-164

### Items in the ⋯ board menu
1. Share (shows faces)
2. About this board — made by, board admins, Description with Save — board-menu.js:331-348
3. Visibility: {current}
4. Print, export, and share — Link (Copy link), Print, Export CSV, Export JSON, Show QR code (Download) — board-export.js:33-75
5. Star / Unstar (switch)
6. Settings — Commenting, Adding members, Company editing, Show complete on fronts, Covers, Card counts, Card aging style — board-menu.js:382-391
7. Change background — Photos, Colours, Gradients, Your own image (Upload / Remove) — board-background.js:53-122
8. Custom Fields — custom-fields.js:253
9. Automation
10. Power-Ups
11. Labels — search, Edit, Create a new label — board-menu.js:305-314
12. Stickers — Standard stickers, Team pack — board-stickers.js:46-80
13. Make template / Convert to board; Create board from template — templates.js:72-82
14. Sync to personal calendar — Make / Copy / Regenerate / Switch off the link — calendar.js:38-58
15. Collections — New collection, Make collection — collections.js:39-60
16. Activity
17. Archived items — Cards / Lists tabs, Search archive, Select all, Restore, Delete for good — board-menu.js:415-470
18. Watch (switch)
19. Copy board (Keep cards, Create board) — board-menu.js:498-499
20. Email-to-board — address, Copy link, List, Position (Top/Bottom), Reset email address, Email me this address — board-email.js:48-68
21. Close board / Reopen board (admin)
22. Report abuse — Reason, What's wrong?, Send — abuse-reports.js:14-58

## Lists
- List head — lists.js:87-455. Controls:
  - name (press to rename)
  - Pinned mark, watching mark
  - card count / limit with over-limit warning
  - Expand (when collapsed)
  - List actions ⋯
- "+ Add a card" — composer with "Enter a title or paste a link", Add card, Cancel, "Make a card from an image…" — lists.js:149; list-menu.js:326-361
- Add another list — List name, Add list, Cancel — list-menu.js:373-391
- List actions menu — list-menu.js:41-119. Items:
  - Add card
  - Copy list…
  - Move list… (Board, Position)
  - Move all cards in this list…
  - Sort by… (Date created newest/oldest, Card name, Due date)
  - Pin / Unpin list
  - Watch
  - Collapse list
  - Set card limit… (Save, Remove limit)
  - List colour
  - Automation submenu: When a card is added to this list…, Every day / Every Monday sort…, Make a rule…
  - Archive this list
  - Archive all cards in this list…
  - Archive completed cards…
- Right-click on a list head opens list actions; on a card it opens Quick edit; on a selected card it opens the bulk actions — right-click.js:1-6

## Card front
Locations: lists.js:186-250, 386-440; front-parts.js:20-22.
- Cover; labels (names shown or hidden with ";")
- Complete checkbox ("Mark {card} complete")
- Title; link card / board card / separator card
- Quick-edit pencil (hover or focus)
- Stickers (draggable)
- Badges, in order:
  1. watching eye
  2. dates (due soon, overdue, complete)
  3. description mark
  4. comments count
  5. attachments count
  6. checklist done/total
  7. location
  8. votes ▲N
  9. Template
  10. Custom Field badges
  11. Mirror badge
  12. member faces (up to 3, then +N)

## Quick Edit (E, pencil, or right-click)
Location: quick-editor.js:37-76.
- Card title field and Save
- Open card
- Edit labels
- Change members
- Change cover
- Edit dates
- Move
- Copy
- Copy link
- Mirror
- Archive

## Bulk selection on the board (Shift+click)
Location: bulk.js:82-135.
- Move, Copy
- Mark complete, Mark incomplete
- Archive
- Per-label add/remove
- Clear selection

## Card detail window
Location: card.js:300-425.

### Cover band
- List name button (opens Move)
- Cover
- Watching eye
- Actions ⋯
- Close the card

### Main column
- Complete checkbox and title (editable)
- "Watching" note
- Action row: Add, Checklist, Members, Attachment (or a Watch button for read-only readers)
- Add menu — Labels, Dates, Checklist, Members, Attachment, Cover, Custom Fields, Stickers, Join/Leave, Watch — card.js:381-394
- Data row:
  - Members (remove face, + add)
  - Labels (+ add; colour-blind switch for read-only readers)
  - Location
  - Votes (Vote / Remove vote)
  - Dates: Start date, Due date and time, Repeats, Set due date reminder, Save/Remove, Mark the due date complete — card-dates.js:23-133; card-parts.js:98-116
- Description:
  - Edit / Add, formatting bar
  - "/" commands: headings, lists, quote, code, divider, link, mention, emoji, image
  - dictation, Save / Cancel, unsaved-draft notice
  - description.js:90-362
- Custom Fields values — custom-fields.js
- Location — map.js
- Attachments:
  - Links / Files; Open, Download, Make cover / Remove cover, Edit (Name), Delete
  - Attach popover: paste a link, display text, choose a file, Insert
  - viewer with Previous / Next
  - attachments.js:61-186
- Checklists:
  - rename, Show/Hide checked items, Delete (confirm)
  - progress
  - items: edit, due date, assign member, item actions (Convert to card, Delete), drag or Alt+↑/↓
  - Add an item
  - Add checklist with "Copy items from…"
  - checklists.js:77-444
- Card buttons (automation) — card-bar.js:114
- "Ask the main agent" — Summarise, Suggest a checklist, Make a cover image; each result has Add / Dismiss — acts.js:121-169

### Side pane: Comments and activity
Location: comments.js:181-372.
- Show / Hide details
- Write a comment… with a formatting bar (Bold, Italic, Strikethrough, Code, lists, Quote), @mention, dictation
- Per comment: Add reaction, Reply, Copy link, Edit, Delete
- Show older comments
- Agent run entries: Open the Run

### Floating bar
Location: card.js:418-425; card-bar.js:59-122.
- Power-Ups popover: per-card features, Stickers, "Open the board's Power-Ups"
- Automations popover: Card buttons, Add button, Rules that act on this card, Open Automation
- Comments pane toggle

### Actions ⋯ menu
Location: card-menu.js:18-42; card-popovers.js:98-290.
- Join / Leave
- Move — board, list, position — card-popovers.js:139-140
- Copy — title; keep checklists, labels, members, attachments, comments, fields; Copy to…; Create card — card-popovers.js:154-187
- Mirror (board and list, then Mirror) — card-popovers.js:205-206
- Make template / Convert to card; Create card from template
- Watch
- Share — Share and more…: Link to this card, Copy link, Embed this card (Copy embed code), Print…, Export JSON, Show/Hide QR code, Email for this card, Card #N — card-popovers.js:263-290
- Archive; then (archived) Restore and Send to board
- Delete (confirm)
- Merge cards (search by name or number) — card-popovers.js:213
- Drag files onto the card ("Drop files to attach them")
- A mirror card has its own reduced window: Open the card, Move, Share, Archive, Restore, Send to board, Delete — card-mirror.js:20-35

## Plan board keyboard-shortcuts dialog
- Opens with "?", or from the Information or Member menus. It has a "Shortcuts enabled" toggle and Close — pages.mjs:151-157

---

# 5. Settings sections (lib/settings-overlay.mjs:12-52; app/settings-nav.tsx)
- "Find a setting" search box ("/" focuses it; Enter opens the first match; Clear search) — settings-nav.tsx:49-67
- **Company group:** Company · Members · Company knowledge · Business lines · Add-ons (Administrators only) · Plan board (when the Add-on is on)
- **Agents group:** Agents · Learning · Routines · Apps
- **Engine group:** Providers · Voice (Managers and above) · Tools' keys (Administrators only) · Usage (Managers and above) · Engine logs and system (advanced) (install-owner Administrator; leaves the overlay)
- **On their own:** Backups (install owner only) · Your profile · Your account · Your voice · About

---

# Keyboard shortcuts found

**gtmworks**
- Ctrl/⌘ K — search box, anywhere (command-search.tsx:44)
- N — new chat, when not typing (lib/composer-focus.ts:6)
- / — Find a setting, inside Settings (settings-nav.tsx:28)
- Composer:
  - Enter sends; Shift+Enter adds a new line
  - ↑ ↓ move in a list; Tab picks
  - Esc closes the list or help, otherwise stops the reply
  - "/" commands, "@" references, "?" quick help (in an empty box)
  - Ctrl+Enter steers
  - Ctrl/⌘+Shift+Space starts or stops dictation; Esc cancels it
  - quick-help.tsx:24-36; composer-mic.tsx:27
- Floating box: arrow keys move it; Esc docks it
- Details panel: ←/→ switch tabs; Esc closes it
- Menus: arrows, Home, End, Esc
- Project rename: Enter saves; Esc cancels
- Kanban:
  - Shift+←/→ moves a task between columns (board.tsx:240)
  - Ctrl+Enter saves a task description

**Plan board** (addons/plan-board/shortcuts.mjs)
- Cards and navigation:
  - Shift+click: bulk-select cards
  - ← ↓/J ↑/K →: move between cards
  - ←/K →/J: move between open cards
  - Enter: open card
  - Esc: close menu or cancel editing
- Clipboard:
  - Ctrl/⌘ C then V: copy card
  - Ctrl/⌘ X then V: move card
  - Ctrl/⌘ V: paste text or a link
- Board:
  - ] : board menu
  - B : boards menu
  - / : search
  - F : filter
  - X : clear filters
  - Q : my cards
  - ; : label names
  - ? : shortcuts list
  - Shift+scroll : scroll sideways
- Card actions:
  - C archive · D due date · − checklist · E quick edit · L labels · 1–9, 0 label by colour · M members · N new card
  - , . move to the bottom of the next list left/right · < > move to the top of that list
  - S watch · Space assign yourself · T edit title · V vote · @ mention
  - Z undo · Shift+Z redo · R repeat
- Editing:
  - Ctrl/⌘+Enter saves text
  - Alt+↑/↓ moves a checklist item
  - Ctrl+Shift+Space dictates; Esc cancels