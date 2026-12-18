# Plan board — options not in FEATURES.md §4

Base: addons/plan-board/ (page code under public/page/). Read from the code of the lab fork on 2026-12-17. Every line here must keep a home in the redesign.

## 1. Card popovers

### Members (card-popovers.js:55-62)
- "Search members" box narrows "Board members"; a row adds or removes the person (tick shows who is on). Empty: "Nothing matches that."

### Labels (card-popovers.js:63-80; labels.js:36-65; labels.mjs:9-23)
- "Search labels…"; checkbox per label puts it on or off.
- Pencil "Edit the label {0}" opens the edit step with a back arrow.
- "Create a new label": create step with the search text filled in and green chosen; the new label goes on the card.
- Label form: preview chip; "Title" (max 100); "Select a colour": 30 swatches (10 colours × subtle/plain/bold); Create or Save; Back; Delete.
- Deleted meanwhile: "That label was deleted meanwhile, so nothing was saved."
- "Colour-blind friendly mode" switch (patterns), saved to the person and shared with gtmworks Settings.
- A new board starts with 6 unnamed labels: green, yellow, orange, red, purple, blue.

### Dates (card-dates.js:15-134)
- Month calendar, previous/next month; arrow keys move between days; a day fills whichever box was focused last.
- "Start date" checkbox + date; "Due date" checkbox + date + time (default tomorrow 12:00).
- "Repeats": Never / Every day / week / month / year.
- "Set due date reminder": None / At the time / 5, 10, 15 min / 1 h / 2 h / 1 day / 2 days before. Hint: the reminder reaches members and watchers.
- Save / Remove. Errors: start after due; date format.
- An unchanged field keeps its stored moment.

### Dates row on the card (card-parts.js:97-118)
- Status tag Due soon / Overdue / Complete; tick "Mark the due date complete"; "Repeats …" and "Reminder …" lines.

### Custom Fields popover and card fields (card-popovers.js:85-91; custom-fields.js:26-113)
- Popover lists each field with its type; choosing one scrolls to it and focuses it.
- Field kinds on the card: Text (max 1000), Number ("Write a number.", < 1e15), Date (+time), Checkbox, Dropdown (coloured options). Unsaved input survives a redraw. Fields marked "on the front" show as badges.

### Move (card-popovers.js:98-141)
- "Move card" › Select destination: Board, List, Position. Another board closes the card: "Card moved to {0}."

### Copy / Create card from template (card-popovers.js:142-188)
- "Card title" (Enter copies); "Keep…" switches shown only when there is something: Checklists, Labels, Members, Attachments, Comments (off by default), Custom Fields (each with a count); stickers always kept.
- "Copy to…" Board / List / Position; "Create card". "Card copied." / "Card copied to {0}." A repeated press makes one copy.

### Mirror (card-popovers.js:189-207)
- Select destination; note "A mirror shows this card on another list or board…"; "Mirror"; "Card mirrored on {0}."

### Merge (card-popovers.js:208-241)
- "Merge cards": search by name or #number; the chosen card is archived; its members, labels, votes (and dates if this card has none) move here. "{0} was merged into this card."

### Delete an archived card (card-popovers.js:219-249)
- "Delete card?" "…There is no undo." Delete.

### Share and more… (card-popovers.js:255-291)
- Print…; Export JSON (card-N.json); "Link to this card" + copy; Show/Hide QR code; "Embed this card" (400×300 iframe code + copy); "Email for this card" (when email-in is on); footer "Card #N · Added {date}".

### How popovers close (card-popovers.js:24-42)
- Esc closes; panels from the Actions menu have a back arrow; focus returns to the opener.

### Attach (attachments.js:118-153; card-bar.js:38-72)
- "Choose a file" (several); hint: drag files onto the card or paste one.
- "Paste a link" + "Display text (optional)" + live Preview + Insert; bad link message.
- "Recent": cards, boards and links recently opened or attached; one press attaches.
- 10 MB limit; "Uploading {0}…"; "{0} could not be attached."

### Attachments section (attachments.js:52-186)
- Links and Files groups; image thumbnails; "host/size · Added {when}"; "Cover" tag.
- Row: Download; Make cover / Remove cover (images); Edit (Name, Save/Cancel); Delete (confirm, permanent).
- Viewer for images and PDFs: "{0} of {1}", Download, close, Previous/Next, arrow keys.

### Cover (attachments.js:207-240; photo-library.js)
- Size Half / Full (disabled until a cover, tip "Pick a colour or an image first."); Remove cover.
- 10 colours; the card's image attachments; "Upload a cover image".
- Photos (when set up): search, "More photos", Unsplash credits; Searching / couldn't load / none found.
- AI "Make a cover image" with "Describe the image (optional)".

### Stickers (attachments.js:272-344; stickers.mjs)
- "On this card": per sticker nudge left/right/up/down (5%), rotate ±15°, "Take {0} off". Hint: drag a sticker on the front to move it.
- 12 gtmworks stickers (star, heart, check, flame, bulb, clock, flag, smile, sparkle, pin, bolt, eyes); "Your stickers" (uploads; delete removes everywhere); "Upload a sticker" (images, 10 MB).
- New sticker: random spot 30–70% and tilt ±15°. Max 30 per card.

### Checklists (checklists.js)
- Add checklist: Title (default "Checklist"); "Copy items from…" grouped by card or (none); Add; AI "Suggest a checklist" with optional description.
- Delete checklist (confirm, permanent).
- Item Assign (search, choose, "Remove member"); item due date (date + time; reminder a day before to the item's person or the card's members).
- Item actions: Convert to card (end of list, keeps person and due); Delete.
- Hide checked items / Show checked items (n) (saved per browser); "Everything in this checklist is checked!"
- Item composer: Enter adds and stays open; Shift+Enter new line; Esc closes.
- Limits: 500 checklists per card, 200 items each.

### Location (map.js; only while the Map Power-Up is on)
- Popover: "Search for a place or address" + Search (Enter only); results; "Or press the place on the map." (reverse lookup); Remove location. Search states: Searching…, {0} places found, none, busy, no place search on this server.
- Card section: map, name, address, Change, Remove. Front badge.

### Card Power-Ups and Automation buttons (card-bar.js:74-123)
- Power-Ups popover: Custom Fields, Voting, Card aging, Calendar sync, Map (each On/Off); Stickers; "Open the board's Power-Ups".
- Automation popover: run a card button; "Add button"; "Rules that act on this card" (admins edit); "Open Automation".

### AI acts (acts.js)
- "Ask the main agent" section with Summarise; more acts inside popovers; "Make a card from an image…" (PNG/JPG/WebP < 2 MB).
- States: working (spinner, Dismiss); suggestion (Add / Dismiss); finished without a suggestion; couldn't do this; no AI model (admins: "Connect one in Providers"; others: "Ask an Administrator…"). Polls every 2 s. Only for people who can change cards and have AI acts on.

### Other card pieces
- Votes: "Vote to see the votes" when hidden; "Only the people this board lets vote may vote…"
- Comment @ list: board people, up to 4 suggested Agents, cards and boards; "Someone of the Company not on this board? Add them from Share".
- Agent replies: is working on it / finished without a comment / couldn't answer / "Open the Run"; Agent comments can't be edited.
- Reactions 👍 👏 ❤️ 😂 🎉 😮 👀 ✅; each comment has a link (#comment-<id>).
- Card and board mentions ("Card on {0}" / "Board"); one you can't see shows as plain words.
- Dictation: click and speak, Ctrl+Shift+Space, Esc cancels, "Finish dictating"; errors for no microphone, no speech-to-text provider, not allowed, failed. Recording never kept.
- Description editor: "/" menu (Heading 1/2/3, Bulleted, Numbered, Quote, Code block, Divider, Link, Mention, Emoji, Image); ":" + two letters suggests emoji; images pasted, dropped or chosen; conflict message "Someone changed this description since you opened it…"; "This card moved to another board…"; "Wait for the images to finish uploading…"
- Compact top band once the title scrolls away: complete circle, title, "+ Add".
- Title: Enter saves, Esc undoes.
- Card window: address becomes c/<id> and keeps ?filter; browser Back closes it; click outside closes; dragging files shows "Drop files to attach them"; pasting a file attaches it.
- Keys in the card: focus trapped; Esc closes viewer › popover › Actions menu › card; Space joins/leaves; arrows and J/K go to next/previous card.

## 2. Board menu panels

### Menu layout (board-menu.js:267-284, 543-552)
- Groups: (1) Share; (2) About / Visibility / Print and export / Star; (3) Settings / Background / Custom Fields; (4) Automation / Power-Ups / Labels / Stickers / Template / Calendar / Collections; (5) Activity / Archived; (6) Watch / Copy / Email / Close or Reopen; (7) Report abuse.
- Panels 354 px with Back and Close; Esc goes back one step, then closes.

### About (board-menu.js:327-355)
- "Made by {0} on {1}"; "Board admins"; description box + Save ("Description saved."); read-only "No description yet."; menu row shows the first 40 characters or "Add a description to your board".

### Visibility (board-menu.js:356-364)
- Private / Company / Public with explanations; admins only.

### Settings (board-menu.js:367-392)
- Who can comment: Nobody / Board members / Board members and observers / Every Member of the Company / Anyone signed in who can see the board.
- Who can add and remove members: Admins only / Admins and members.
- "Company editing" switch.
- Cards and lists: Show complete status; Card covers; Card counts; Card aging Fade/Wear (with that Power-Up).
- Non-admins: "Only a board Admin can change these settings."

### Labels panel and Watch (board-menu.js:299-324)
- Label search, Edit, "Create a new label", colour-blind switch. Watch switch.

### Activity (activity.js:23-39)
- All / Comments tabs; 50 at a time, "Show more"; empty texts.

### Archived (board-menu.js:395-476)
- Search (200 ms debounce); Cards / Lists tabs; Select all; "{n} selected"; Restore selected; Delete selected… (confirm "Delete for good"); per row Restore and Delete; card name opens the card; "in {list} (archived list)"; "Restore its list first, then restore the card."

### Copy board (board-menu.js:479-500)
- Name; Visibility; Keep cards; note (archived not copied; you become Admin); Create board opens it.

### Close and delete (board-menu.js:93-164, 502-515)
- Close ("Nobody can change a closed board…"); Delete only for a closed board ("…There is no undo.", "Delete for good"); closed-board banner; join button; click the title to rename.

### Background (board-background.js:53-73)
- Photos tile (when set up) and Colours tile; Upload an image; Remove background; 10 colours; gradients Dawn, Ocean, Meadow, Dusk; Unsplash search with credit at the board's foot; messages Uploading / changed / changed to the photo by {0}.

### Stickers panel (board-stickers.js)
- Standard (12) and Team pack; drag onto a card front (lands where dropped) or press and hold then click a card or Enter; Esc or click elsewhere lets go; viewers only look.

### Template (templates.js)
- Make template / Convert to board; template banner; category (No category, Business, Design, Education, Engineering, Marketing, Project management, Remote work); "Create board from template" (name, visibility, Keep cards; note on what comes along); built-in "Campaign plan" lists.

### Collections (collections.js)
- Checkbox per Company collection; new collection name + "Make collection"; hidden from guests.

### Calendar sync (calendar.js)
- Make a calendar link; read-only link; Copy; Regenerate (old one stops); Switch off.

### Power-Ups (features.js)
- Built-in: Custom Fields, Voting, Card aging, Calendar sync, Map, List Limits.
- Outside services via gtmworks Connect: Google Drive, Slack, Dropbox, Miro, Figma, GitHub, Zapier, HubSpot, Google Calendar, Canva, Buffer, BambooHR, Google Sheets.
- Directory: Featured, Made by gtmworks, Enabled (count), Custom; 11 categories; search; detail page (Overview, Back); Add / Remove.
- Plug-icon popover: empty picture + "Add Power-Ups"; list of what's on with a Settings gear.
- Per Power-Up settings: Card aging (Fade/Wear); Voting (Board members / Members of the Company; hide counts until you vote); List Limits (note); Custom Fields (Open); Calendar sync (link); every one "Disable Power-Up".
- `?power-ups` opens the directory; the menu row shows how many are on.

### Custom Fields panel (custom-fields.js:152-240)
- Rows: name · type · "on the front"; move up/down; Edit; "New field" (name + Text/Number/Date/Checkbox/Dropdown).
- Edit: rename; type fixed; "Show on card front". Dropdown options: name, colour (10 or none), move, remove, add.
- Delete requires typing the field's name. Limits 50 fields, 50 options; duplicate message; off message.

### Automation (automation.js; rule-editor.js; rules.mjs; buttons.js)
- Side menu: Rules, Scheduled, Due date; Card buttons, Board buttons; View apps; Suggestions, Reports, Activity, Send feedback.
- Empty page with examples + "Watch video overview".
- Rule row: on/off; the rule as a sentence; "Runs as X. Last ran…"; Edit; Run now (scheduled); Copy; Log; Delete. Stopped rule messages.
- Activity: no monthly limit note; Show (every rule and button / one); warnings-and-errors filter; Info/Warning/Error; Load more.
- Editor: Select Trigger › Select Action (up to 10) › Review; Save rule; name defaults to its trigger.
- Card trigger: event, in any list or one; By anyone / the rule's maker / a member / anyone except X.
- Card events: added, created, moved, completed, marked incomplete, label added/removed, person joined/left, attachment added, comment posted, checklist added, item added/checked/unchecked, field set/cleared.
- Schedule: every day / working day / certain weekdays / monthly (day N, last day, last working day, nth weekday) / yearly / once; time; on the cards of a list or none (reports only); time zone shown.
- Due-date trigger: amount + Minutes/Hours/Days/Working days/Weeks/Months. List trigger: made/renamed/archived. Button trigger.
- Actions: move/copy to top or bottom of a list (other boards too, with or without comments); complete/incomplete; due complete/incomplete; remove labels/one label/people/checklists/a checklist/attachment/link/stickers/cover/start/due/both; join/leave; set start or due (relative, named days, fixed, optional time); sort a list (9 keys, asc/desc, second key); add label; add person; post comment (4000); mention an Agent; make a report (snapshot/due soon/mine/overdue); make a card; add checklist; set/clear field; checklist item check/uncheck/add/remove/assign/set due.
- List menu "Sort" makes a daily 09:00 rule.
- Buttons: title + 12 icons; ready-made card (Done, I'm on it, Due next week, Clean up) and board (Sort by due date, Mark all complete); "Close the card after running"; Success / error with "Go to activity log" / off / running; delete confirm; empty texts.
- Reports: 4 kinds, Mondays 09:00, write a card at the top of a list.
- Suggestions with Add (due in 2 days once moved; move finished cards; sort every morning).
- App automations empty state + Connect apps. Feedback box (lands on the abuse-reports page).

### Email to board (board-email.js; mail-in.mjs)
- Off for people who can't comment; "Your account has no email address."; subject codes @member and #label; email to a card's address becomes a comment.

### Print and export (board-export.js; export.mjs)
- CSV with card id, number, name, link, description, list, labels, members, start, due, complete, archived, checklist done/total, attachments, comments, votes. QR says private or public.

### Report abuse
- Spam / Harassment or hate / Inappropriate content / Someone's private information / Something else; "What's wrong?"; "Send another report".

## 3. Views (views.js)
- Switcher: Board / Table / Calendar / Timeline / Dashboard / Map (Map with its Power-Up); saved per person; arrow keys, Home, End.
- Table: drag handle, Card, List, Labels, Members, Due, Custom Fields; sort A–Z / Z–A / Board order; move rows by drag or arrows; complete circle; cells open List (moves the card), Labels, Members, Dates; floating Add (Card / List); empty text.
- Calendar: Month / Week; month picker; Previous / Today / Next; "Sync to personal calendar"; cards and checklist items on due days; drag or Alt+arrow moves due (and start by the same amount); "+ Add" on a day (due at noon); 3 per day then "{n} more" / "Show fewer"; empty texts.
- Timeline: Day/Week/Month/Quarter/Year; group by List/Members/Labels/None; Today; step; "{from} to {to}"; drag bar moves both dates, drag an end changes one; complete box; "Not scheduled" folder per group; "Add a card with its dates"; empty group text.
- Dashboard: 4 starting tiles (per list / due / member / label); Bar / Pie / Line; up to 12 tiles; tile Edit/Delete; Add tile (type › count cards per › Add); groups (Complete, Due soon, Due later, Overdue, No due date, Unassigned, Other); "Displaying {0} out of {1}"; empty texts.
- Map: Street / Satellite; "+ Add card" at centre or press the map (name + list); full screen; zoom; drag/wheel/keys; "{n} cards on the map · {m} with no location".

## 4. Filter and search
- Board filter: Complete yes/no; Due none/overdue/day/week/month; Activity 1/2/4 weeks / none; Members none/me/chosen; Labels none/chosen; Any / Exact match; Collapse lists with no matches; 3 people and 4 labels shown, rest in a searchable dropdown; saved in ?filter= across views; banner "Showing {0} of {1} cards"; list heads m/n; Q my cards, X clears.
- Search words: @name/member:, @me, #label/label:, board: list: name: description: checklist: comment:, has: (attachments/description/cover/members/stickers/checklists/comments), due: (day/week/month/overdue/complete/incomplete/N days), created: edited:, is: (open/archived/complete/incomplete/starred), sort: (created/edited/due), - to exclude, quotes; 500 characters, 20 terms; "Not understood, so left out".
- Search page: last updated; board picker; include closed and archived; only starred boards; include descriptions (on); sort (changed / newest / due); clear all; clickable search-word help; saved searches.
- Top search box: suggestions as you type; Enter opens the Search page.

## 5. Home, workspace, account, notifications, admin
- Home side menu: Boards, Templates, Home; Workspace (Boards, Views, Members, Settings, Export for owners); Create Workspace (install owner, shows the CLI command); My cards, My activity, Your account; owner links Guests, Import a board, Reported content.
- Home: popular templates (category, dismiss, Browse); Starred; Recently viewed; Workspace block; collection filter; board tiles with star; "Create new board" (background 10 colours + 4 gradients with preview, title, workspace, visibility, start with a template + Keep cards); Closed boards folder; Collections folder (rename, delete, make).
- Home feed: Up next (due tags), Recently viewed, My cards link, empty state.
- Templates gallery: category chips, built-in first, "Use template", "Show on Home".
- Workspace Export: CSV or JSON of all boards; past exports.
- Account pages: Activity / Cards / Search; My cards filters (keyword, board, sort, status, dates, active, clear); Company views (board picker with all/none, Table / Calendar, due filter, show completed).
- Notifications: bell filter (All, Mentions, Comments, Added to me, Due dates, Card changes, Boards) grouped by board; desktop and phone push (iPhone needs home screen); email Never / Periodically / Instantly; email topics (mentions, comments, due dates, removed from card, attachments, created, moved, archived).
- Abuse reports page (Mark handled, order, Automation feedback); Guests (Remove guest); Import a board (JSON ≤ 32 MB, match each person to a Company person / invite as Guest / name only, optional key and token for files, report of what came in); private board "Ask to join"; invitation "Join board"; card embed page.
- Create a board with AI: describe › Generate › proposed board (lists, cards) › Create / Discard / Try again; limits 12 lists, 20 cards per list, 100 cards.
- There is no Inbox or Planner in the Plan board today.

## 6. Small behaviours
- Keys beyond the dialog: B board finder; Ctrl/Cmd+C/X/V copy, cut, paste cards (across boards; pasted text or link over a list makes a card; a link on an open card attaches); 1–9, 0 toggle the label of that colour; , . < > move to the next list; R repeat; Z / Shift+Z undo/redo with an 8 s "Press Z to undo" flag; ; shows label names; keys work on an Arabic layout; "Shortcuts enabled" setting.
- Mouse and touch: right-click menu; press and hold to drag on touch; edge auto-scroll while dragging; Shift+wheel scrolls sideways; dragged card's place fades to 35% with a copy following the pointer; bulk selection up to 20 (Shift+Enter, Esc clears; no multi-drag).
- Saving: optimistic, one at a time; refused saves explained and reloaded; a refused move puts the card back; gives up after 300 s. Live: Live / Reconnecting… / Disconnected with backoff; role change reconnects; reload once after an add-on update; list-limit warning; error states (board missing, failed to load, failed to save, read-only, closed).
- Motion today: only the AI pulse and the dictation dot, plus small transitions. Most confirmations are read to screen readers only; the visible one is the undo flag.
