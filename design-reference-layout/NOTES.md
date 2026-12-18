# gtmworks layout · round 1 notes

Open `app/index.html`. The strip at the bottom jumps between the 9 screens; screens 3, 4 and 8 also show their states (quick edit, dragging, filter, board ⋯ / side peek, open full, Labels / phone Chats, Plan, Card, Drawer). Hash routes: `#/chats`, `#/inbox`, `#/plan[/quick|/drag|/filter|/menu]`, `#/card[/full|/labels]`, `#/kanban`, `#/dock`, `#/search`, `#/phone/<chats|plan|card|drawer>`, `#/where`.

Files:
- `system/tokens.css`: colours, type, spacing, radii, shadows, shell sizes, the label palette.
- `system/motion.css`: the one motion system.
- `system/components.css`: every component, plus the phone layout.
- `system/shell.js`: the app engine. It draws the rail, top bar, panel, Agent strip and Lead's dock; it also runs popovers, ⌘K, toasts, FLIP, count ticks and the keyboard.
- `system/data.js`: the sample data, and every Plan board option grouped into menus.
- `app/screens.js`: the screens.
- `app/index.html`: the entry point and the screen strip.

The phone layout is a container query on the app, so the same code renders inside the phone frame on screen 8 and at a real 390 px width.

## The 11 glitches

| # | Glitch | Fix |
|---|---|---|
| 1 | The card peek covers the Work header and board controls | The peek lives inside the board area, under the single header row, so Filter, Share, Power-Ups, Automation, ⋯ and Create stay visible and clickable. The peek header has **Open full** (and **Side peek** to return). The board gains end padding equal to the peek's width, so lists under it can be scrolled into view. Checked in Chromium: no header control is covered with the peek open, with the dock open, or with both. |
| 2 | Cover band is a flat bright fill | Covers are `color-mix(cover 38%, card surface)` on fronts and 30% in the peek: a quiet tone of the hue, 32 / 48 px tall. |
| 3 | Floating bar covers the activity list | Power-Ups · Automations · Comments is a footer row in the peek's grid (`auto` row). It takes its own 40 px and covers nothing. |
| 4 | Three stacked bars (124 px) | One header row merges the Plan/Kanban tabs, the board switcher, star, views, faces, Filter, Share, Power-Ups, Automation, ⋯, Live and Create. Board content starts at **84 px** (measured: board top 84, first list 96), 40 px higher. Under 1180 px of page width the labels fold into icons (names kept for screen readers). |
| 5 | The dock covers the board header | The dock starts under the header row (top = 40 + 44), so every header control stays reachable. Boards gain trailing scroll room equal to the dock's width; the chat column re-centres beside it; an open peek moves left of the dock instead of under it. |
| 6 | Breadcrumb truncated to "W / P. / Cont…" | The breadcrumb is gone. The header row already says where you are: the rail's current item, the Plan/Kanban tab and the board name. |
| 7 | Board name shown four times | It is read in one place, the board switcher in the header, which is also the one control that switches it. The peek no longer repeats it; Lead's dock says "this board"; the phone's top bar says "Work". |
| 8 | "Work" is a heading twice | The rail says Work. The Work page has no "Work" heading (its tabs are Plan and Kanban); the folded panel is titled "Boards". |
| 9 | Phone task chip truncates its title | On a phone the chip is a two-column grid: the title wraps in full beside the Agent's face, and "Open the task" is a full-width button underneath. |
| 10 | Rail Inbox badge overlaps the icon | The badge starts at the icon's right edge (`left: 50% + 10px`). Measured: icon right 41.5 px, badge left 41.5 px, no overlap. Same rule on the phone tab bar. |
| 11 | Last lists cut with no sign of sideways scroll | An edge shade plus a counted button ("2 more lists ›") appears while lists are off-screen; a matching "‹" appears once you scroll. Shift+scroll scrolls sideways. On a phone, list chips above the board jump to any list and show its count. Kanban gets the same treatment ("5 more columns"). |

## Colour rules kept
- Orange (`--wait #e8962a`, text `--wait-ink #f0a443`) appears only for "waiting on you": Inbox counts, the "Waiting on you" tags, the Kanban attention strip, the orange dot on the phone menu button, and the state dot of an Agent waiting on you.
- Selection and the current place use ink: a lighter surface plus a 2 px ink bar on the rail, panel rows and Agent strip; an ink underline on tabs. Primary buttons are ink (`--solid`), not orange.
- No logo: "gtmworks" is set in type. The rail's top tile is the Company's initial (company switcher), not a mark.
- Agents are orbs in their own colour (Lead indigo, Copywriter sky, Ads Analyst rose, SEO Writer teal). People are quiet grey initials.
- Labels keep Trello's full palette: 10 hues × 3 strengths (30 colours, all in Create a label), retuned for dark. White text on every normal-strength label is at least 5.4:1.

## Tokens

**Type.** One scale: 11 / 12 / 13 / 14 / 16 / 20 px.
- Desktop body is 13, phone body 14.
- Line height is 1.5, or 1.3 for titles.
- Weights are 400 / 500 / 600.
- Inter for Latin, IBM Plex Sans Arabic for Arabic (served from `system/fonts`).
- Every content block has `dir="auto"`; the interface stays LTR.

**Spacing.** A 4 px grid: 4, 8, 12, 16, 20, 24, 32, 40, 48.
- Rows are 28 px on desktop (32 for emphasised buttons) and 36 to 44 px on the phone.
- Shell: rail 64, panel 248, top bar 40, header row 44, Agent strip 48, dock 360, peek 600, Plan list 264, Kanban column 256.

**Radii.** 4 / 6 / 8 / 12.

**Contrast.** Measured with a script from the token values:

| Text | On main | On card | On popover |
|---|---|---|---|
| ink-1 | 16.6:1 | 14.2:1 | 13.9:1 |
| ink-2 | 10.8:1 | 9.6:1 | — |
| ink-3 (secondary) | 6.9:1 | 6.4:1 | 6.2:1 |

- Wait text on its tint: 7.1:1.
- Danger on a card: 5.4:1.
- Focus ring: teal `#5ee0cc`, 2 px, used for nothing else.

**Motion** (`system/motion.css`).
- Durations: 120 ms for hover, press, toggles and ticks; 180 ms for popovers, menus and the tab underline; 260 ms for panels, the peek, the dock and the drawer. Exits run at 80 / 120 / 170 ms.
- Easings: `cubic-bezier(.16,1,.3,1)` for entering, `cubic-bezier(.4,0,1,1)` for leaving.
- Only transform and opacity move.

What moves where:
- Popovers grow from their anchor (the origin is set from the anchor's centre).
- The panel slides from the start edge; the peek and the dock slide from the end edge.
- The phone drawer slides its full width.
- Tabs move their underline.
- Cards FLIP when they are dropped, sorted, moved by keyboard, archived or restored.
- A dragged card tilts 3° and lifts.
- Counts tick, for example the Inbox count after Approve.
- Lists rise with a 30 ms stagger.
- Content loads with skeletons: Lead "writing…", Refresh on Kanban, Numbers, Ask Lead results.
- `prefers-reduced-motion` turns everything into fades: no travel, no tilt, no FLIP.

## Keyboard
- **Anywhere:** ⌘K / Ctrl K opens search and jump-to. Its scopes are Everything, This board, Conversations and Settings; ↑↓ move, Enter opens, Tab changes the scope. ⌘J opens Lead. `?` lists the shortcuts. Esc closes the top layer in this order: popover, ⌘K, dialog, quick editor, drag, drawer, card or task, dock. Focus returns to the control that opened the layer, even after a re-render.
- **Plan board:** F filter, X clear filters, Q my cards, `;` label names, B boards, `]` board menu, `/` search this board, N new card, E quick edit, Enter opens a card. ←↓↑→ and J/K move between cards. `,` `.` `<` `>` move a card to the neighbouring list. Shift+click selects several cards and shows a bulk bar. Menus take arrows, Home and End.
- **Kanban:** Shift+← → moves the open task between columns.

## What works, what is a placeholder
**Works:**
- Every screen and every popover, from a click or a shortcut.
- Real drag with tilt and FLIP.
- The quick editor: rename, plus Labels, Members, Dates, Cover, Move, Copy and Mirror.
- The add-card composer stays open for the next card.
- Add list, rename list in place, sort a list, collapse a list, set a card limit, archive a list with Undo.
- Filters that really filter.
- Label toggling and creating a label with the 30-colour palette.
- Checklist progress, comments, Ask Lead with Add / Dismiss.
- Inbox Approve / Decline / answer with Undo and a ticking count.
- Chat send with Lead's reply.
- The dock thread.
- New task form validation (the error shows after you submit, next to the field).
- Settings › Plan board.
- The phone instance, including its drawer.

**Placeholders, on purpose (round 2+):**
- **Second-level panels of the board ⋯ menu, list menu and card ⋯:** they list every control they will hold, but clicking one only shows a note. Visibility and Labels already work.
- **The five other views, Automation, Power-Ups and Boards home:** they answer with a note.
- **Numbers:** a placeholder page.
- **Settings sections other than Plan board:** placeholder panes.

## What I could not place, or changed
- **Theme (Light / Dark / System) from the old member menu:** removed, because the brief says dark only with no theme switch. Logged on screen 9.
- **"Compare layouts" lab toggle:** not carried over. It was a lab-only switch between the old layouts.
- **Drag on the phone:** not built. On a phone, cards move through quick edit › Move or the card's list chip. Touch drag is a later-round item.
- **Departure from the generic design baseline:**
  - Body text is 13 px on desktop, below the usual 16 px floor, because the brief asks for ClickUp-like compact density. The phone body is 14 px, and Settings › Appearance (Compact / Comfortable) is where a larger size belongs.
  - Inter is used as the display face too, because it is gtmworks' own typeface in DESIGN.md.

## How it was checked
Headless Chromium 1440 × 900 and 390 × 844:
- **Screens:** every screen and state was captured and looked at.
- **Popovers:** a script opened all 14 header and rail popovers, all 12 card popovers and all 5 Kanban popovers. It confirmed each fits inside the viewport and that Esc returns focus to its trigger.
- **Covered controls:** it checked that no header control is covered with the peek, the dock, or both open.
- **Flows:** it ran a real mouse drag (tilt measured, card landed in the target list), the composer, the label toggle, Inbox approve (count 3 → 2), chat send, ⌘K → Enter, ⌘J, the settings dialog, the shortcuts dialog, F, and a popover inside the phone frame (it stays inside the phone).
- **Errors:** the final run logged no errors.

Not checked:
- A real touch device.
- A screen reader.
- The reduced-motion branch in a browser. It is in the CSS but was never switched on during testing.

## Round 2

Brief: `ROUND-2.md`.

New files:
- `app/card.js`: the card window.
- `app/card-pops.js`: every popover the card opens.
- `app/board-menus.js`: the board ⋯ panels, the list ⋯ panels, Create from template, the member card and sticker placing.
- `app/assets/cashflow-frame.svg` and `app/assets/reel-storyboard.svg`: two diagrams drawn in code, used as image attachments.

The old card and menu code was removed from `app/screens.js` (it is now 846 lines). Every file stays under 1,000 lines.

### Fixed: critique/round-1.md (7 Fix, 5 Quick wins)
1. **Sticker colour.** The sticker is now an ink-2 line glyph on a small disc. No orange outside "waiting on you".
2. **Avatar and badge sizes.** Avatar initials snap to 11 / 12 / 14 px by face size, and the bell count is 11 px.
   - The odd sizes came from `h3`'s browser default: `h1–h4` now inherit their size.
   - Rendered sizes measured after the fix, across Chats, Inbox, card, Kanban, dock and Where: 11, 12, 13, 14, 20 (16 appears in dialog titles).
3. **Phone touch targets.** These are now 44 px:
   - Send, composer buttons, header buttons and chips.
   - The dock's Private / Team toggle: 40 px inside a 44 px row.
   - Calendar days: 40 px.
   - Every small checkbox sits in a 44 px `.hit` label that doesn't move the layout.
4. **Settings › Appearance.** Under "You": Compact / Comfortable. Comfortable sets rows to 32 px and body text to 14 px, and the choice is remembered.
5. **Inbox.**
   - The per-row "Waiting on you" tag is gone while the "Waiting on you" filter is on.
   - Only the first unresolved approval's Approve is solid; the others are filled.
6. **Where everything went.** The repeated `<h1>` is removed. On the phone the page-head row hides too, so the title shows once.
7. **Card at 390 px.** Property labels wrap and have a max width, so "Explainer" and "Reel" no longer overflow.

Quick wins:
- **Kanban select box:** moved to the tile's bottom-right corner, so titles start at the same edge as Plan cards.
- **Agent strip:** no white "new" dot when the state dot is already orange.
- **Phone message actions:** they show only after you tap the message.
- **Phone Inbox time:** back on the title line.
- **Filter popover:**
  - It is now two columns, 560 px wide on desktop: keyword, members, status and due on the left; labels, activity and match on the right.
  - Labels shows 5 (two to a row) plus "Show all 10 labels".
  - Activity folds behind a disclosure and now really filters.
  - Measured height: 777 → 501 px at 1440 × 900. On the phone it is one column and scrolls inside the window.

### Fixed: the five found by looking (B)
1. **Focus ring on the page.** Programmatic focus on a region (the page, a card title) draws no ring. Keyboard focus on controls still does.
2. **"N more lists".** It has its own 48 px gutter at the board's edge, with a chevron and the count at list-header height. It never covers a list or a card.
   - The dock and the peek now take their width out of the board's viewport instead of covering it.
   - With the dock open, the gutter sits just left of the dock.
   - Kanban works the same way.
3. **Bell count.** It sits 2 px inside the top bar, and the top bar has a 16 px end padding, so the window corner no longer clips it.
4. **Agent strip.** State dots sit inside the face, and the faces are 8 px apart.
5. **Lead's dock.** It opens on **Private**. The foot says "Private: only you and Lead read this. Press Team to share it with Mona, Karim and Omar." The Team button names the same three people.

### Built: the card window (C)
**Side peek and Open full.** The card window has:
- a list chip that opens Move;
- watch and Open full;
- the ⋯ actions;
- a compact band that slides in once the title scrolls away (complete circle, title, + Add);
- an archived banner and a template banner;
- a drop-files cover ("Drop files to attach them"); pasting a file also attaches it.

Keys: Space joins or leaves, J / K go to the next or previous card, the title saves with Enter and undoes with Esc.

**Members.** Search, tick to add or remove, "Nothing matches that." Each face opens a card: name, role, View profile, Remove from board.

**Labels.**
- Search; edit and create with a back arrow; preview chip; title up to 100 characters.
- 30 colours plus "No colour"; Save, Delete with a warning.
- The "deleted meanwhile" message.
- Colour-blind friendly mode draws a pattern per hue on every label and swatch.

**Dates.**
- Month calendar with previous and next month; arrow keys move between days; a day fills the box focused last.
- Start date, and due date with time.
- Repeats (5 choices) and reminder (all 9 choices, with its hint).
- Save and Remove, with the start-after-due and format errors.
- The dates row shows Due soon, Overdue or Complete, a Complete tick, and the repeat and reminder line.

**Checklists.**
- Add, with a title and "Copy items from…" grouped by card.
- Lead's "Suggest a checklist", with its working and suggestion states.
- Items: edit in place; Enter adds and keeps the box open.
- Per item: assign (search, Remove member), due date with its reminder note, convert to card (keeps person and due), move up / down, delete with Undo.
- Hide or show checked items (n), "Everything in this checklist is checked!", and delete with a confirm.

**Attachments.**
- Choose files: real files, a 10 MB limit, "Uploading…", images measured.
- "Search or paste a link", which filters recent cards, boards and links, or shows a live link preview with display text and Insert. A bad link gets a message.
- Links and Files groups, image thumbnails, a Cover tag.
- Per attachment: Download, Make or remove cover, Edit name, Comment, Delete with a confirm.
- A viewer with "n of m", Previous / Next, arrow keys and Download.

**Cover.**
- Half / Full, disabled until there is a cover, with its tip.
- 10 colours, the card's image attachments, and upload.
- Photos search shows a "not set up on this server" state.
- Lead's "Make a cover image" shows the no-image-model state.
- Remove cover.
- On the board, Full turns the whole card front into the cover tone.

**Custom Fields.** All five kinds:
- Text, up to 1,000 characters.
- Number, with "Write a number." under 1e15.
- Date with time.
- Checkbox.
- Dropdown with coloured options.

Unsaved input survives a redraw. "On the front" fields show as badges. The Fields popover lists each field with its type; choosing one scrolls to it and focuses it.

**Location (Map Power-Up).**
- Search on Enter, with Searching…, the "N places found" count and an empty state.
- Real places in Cairo.
- Press the map to pick the nearest place.
- Remove location.
- The card section shows the map, name, address, Change and Remove.

**Stickers.**
- 12 gtmworks glyphs (no emoji) and a team pack.
- Your own uploads, deleted everywhere when you delete them.
- On this card: nudge in 4 directions by 5%, rotate ±15°, take off, up to 30.
- Drag a sticker or place it from the board menu.

**Votes.** Vote and Remove vote, voter faces, and the "Only the people this board lets vote may vote" tip.

**Move, Copy, Mirror, Merge.**
- **Move and Copy:** board, list and position. Copy adds a title and "Keep…" switches with counts (comments off by default).
- **Mirror:** with its note. A mirror card opens a reduced window (Open the card, Move, Share, Archive, Delete).
- **Merge:** search by name or #number, then a confirm. It moves members, labels, votes and dates, and archives the other card.
- **To another board:** closes the card, with "Card moved to {board}."

**Template.** Make template / Convert to card; a template banner; "Create card from template" with a title, Keep… and the list.

**Share and more.**
- Print… and Export JSON (a real download).
- Link with Copy.
- QR code: an honest placeholder.
- Embed code with Copy, and the card's email address with Copy.
- "Card #42 · Added Dec 15".

**Archive and Delete.**
- Archive puts a banner on the card with Restore, Send to board and Delete.
- Delete confirms "There is no undo".

**Power-Ups and Automation at the card's foot.**
- Power-Ups: Custom Fields, Voting, Card aging, Calendar sync and Map, each On / Off; Stickers.
- Automation: run card buttons (they really move the card or set a date); Add button (title, 12 icons, action, close after running); the rules that act on this card.

**Ask Lead.** Summarise, Suggest a checklist, Make a cover image and Make a card from an image, with every state:
- working, with Dismiss;
- a suggestion, with Add and Dismiss;
- finished with no suggestion;
- couldn't do this, with Try again;
- no image model, with "Connect one in Providers".

**Comments.**
- Formatting bar.
- An @ list: @card, @board, people, up to 4 Agents, cards and boards, and the "Add them from Share" note.
- An Agent mention gets "is working on it…", then a reply with "Open the Run". Agent comments can't be edited.
- Reactions: the 8 quick ones plus a full emoji grid.
- Reply, Copy link (#comment-id), Edit, Delete with a confirm.
- Show / Hide details.

**Description.**
- Long text folds behind Show more / Show less.
- Text style menu (Normal, H1–H3).
- Bold, Italic, More formatting (Strikethrough, Code, Clear formatting) and Formatting help.
- Lists, Link, Image (upload, with "Wait for the images to finish uploading").
- Mention and Emoji; a "/" block menu; ":" plus two letters suggests emoji.
- The conflict message ("Someone changed this description since you opened it…", with "See their version" and "keep yours"). On Cash flow, Mona's edit lands 6 s after you open the editor, so the state can be seen.

**Dictation.** A listening state with a level meter, Finish dictating, and Esc to cancel. Finishing shows the honest "No speech-to-text provider is connected… Recordings are never kept."

### Built: the board's menus (D)
**Board ⋯.** Seven groups, as PLAN-BOARD-OPTIONS §2. Panels are 354 px with Back and Close; Esc goes back one step, then closes. The panels:
- **About:** made by, admins, description with Save.
- **Visibility.**
- **Print and export:** link, Print, real CSV with every listed column, JSON, and a QR placeholder with its public / private note.
- **Settings:** 5 comment levels, 2 member levels, Company editing, show complete, covers, counts, card aging. Each one changes the board.
- **Change background:** 10 colours, 4 gradients (Dawn, Ocean, Meadow, Dusk), upload, a photos "not set up" note, Remove.
- **Custom Fields:**
  - Each row shows name · type · on the front, with move up / down and Edit.
  - Edit: rename (the type is fixed), Show on card front, and dropdown options (name, colour or none, move, remove, add).
  - Delete only after typing the field's name.
  - New field, with the duplicate-name and 50-field limits.
  - **Suggested fields:** Platform, Publish date, Priority, Status, Risk and Effort, each one press, with ready options.
- **Labels:** search, edit, create, **No colour**, colour-blind mode.
- **Stickers:** standard and team pack; drag onto a card front, or press and then click a card; Esc lets go.
- **Make template:** template banner, category, Create board from template (name, visibility, Keep cards, note), and the built-in "Campaign plan".
- **Sync to personal calendar:** make, copy, regenerate, switch off.
- **Collections:** tick per collection, make a new one.
- **Activity:** All / Comments, Show more, empty texts.
- **Archived items:**
  - Search, debounced 200 ms; Cards and Lists tabs.
  - Select all, "n selected", Restore selected, Delete selected with "Delete for good".
  - Each row: Restore, Delete, and the name opens the card.
  - The "(archived list)" note and "Restore its list first, then restore the card."
- **Watch:** a switch.
- **Copy board:** name, visibility, Keep cards, **Keep templates**, the note.
- **Email-to-board:** address, Copy, list and position, Reset, Email me.
- **Close board:** a closed banner with Reopen and Delete. Delete has its own confirm and leaves an empty state with Undo.
- **Report abuse:** 5 reasons, "What's wrong?", Send, "Send another report".

**List ⋯.** Every item has its panel:
- add card; copy list; move list (board, position); move all cards; sort (4 keys, FLIP); card limit; colour (10 or none, a 3 px bar on the list); pin; watch; collapse;
- the automation shortcuts (they point to round 3);
- archive list; archive all cards; archive completed cards. Each has a confirm and Undo.

**Elsewhere on the board.**
- **Create from template…:** the button beside "Add a card" lists template cards (pick one → Create card from template) and "Create a new template".
- **Member faces:** each face in the Work header opens its member card; +2 opens Share.
- **Watching eye:** beside the board name while you watch the board.
- **Visible confirmations:** every change shows a short toast at the foot with **Undo** when there is one, and **Z** undoes it.
  - It stays 8 s when it can be undone.
  - Only the newest toast shows, so toasts never stack over the board.

### Still a placeholder
- **Automation and Power-Ups** (board ⋯ rows and the board Power-Ups directory): a note says round 3. The card's own Power-Ups switches and card buttons work.
- **Photo search:** shows the "not set up on this server" state.
- **Lead's cover image:** shows the "no image model" state.
- **QR codes:** a labelled box, not a scannable code.
- **Dictation:** ends in the "no speech-to-text provider" message.
- **Another board:** the prototype has one Plan board. Moving, copying or mirroring a card or list "to another board" shows the right confirmation but doesn't draw that board. The same goes for "Create board" from Copy and Template, which only adds the name to the board switcher.
- **Print:** uses the browser's own print dialog.
- **Reaction emoji:** the headless Chromium used for checking has no emoji font, so they render as boxes there. They are plain Unicode and show in any desktop browser.

### How round 2 was checked
Headless Chromium at 1440 × 900 and 390 × 844, by a script that clicks like a person. Results:
- **Popovers:** it opened 148 popover states (6 more clicks landed while another popover was closing; a second probe opened those: member card, Add to card, card templates and list menu, at both sizes): every card popover, each Add-to-card item, each Card-actions panel, label edit and create, the dates calendar with a real day pick and Save, attach with a typed link, the checklist AI flow, the emoji grid, the "/" and editor menus, all 17 board-menu panels, the field editor, all 9 list-menu panels, card templates and the member card.
- **Measurements:** each one was measured for leaving the window and for clipped content. Zero left the window and zero clipped.
- **Esc:** from every Card-actions panel, Esc went back one step.
- **Flows:** Ask Lead went working → suggestion; an @Lead comment got an Agent reply; the attachment viewer opened at "1 of 3"; the dock opened on Private.
- **Errors:** no console errors in the final run.

The screenshots were looked at. Two problems found that way were fixed:
- the dropdown field showed an empty chip;
- the phone viewer was off-screen and phone toasts sat over the tab bar.

Not checked:
- a real touch device and a screen reader;
- drag-and-drop of real files from the desktop (the code path is the same as Choose files);
- the reduced-motion branch in a browser.

## Round 3

Brief: `ROUND-3.md`.

New files, each under 1,000 lines:
- `app/qr.js` (84 lines): real QR codes.
- `app/roles.js` (66): the View as switch and the permission table.
- `app/gaps.js` (182): the round-2 missing options.
- `app/automation.js` (269): the Automation engine and panel.
- `app/automation-editor.js` (213): the rule editor and "Lead writes the rule".
- `app/power-ups.js` (122): the Power-Ups popover, directory and settings.
- `app/round-3.css` (158): this round's styles, loaded after `system/components.css` (896 lines).
- `app/assets/cashflow-reel-brief.pdf`: a one-page PDF attachment for the viewer.

### A. critique/round-2.md
Fix:
1. **Kanban at 390 px:** `.kwrap` has one `minmax(0, 1fr)` column, so the task window fits.
2. **Phone touch targets:** see "Measured touch targets" below.
3. **Board rename:**
   - A double-click on the board name, or the switcher row, swaps the name for an input. Enter saves; Esc cancels.
   - Checked: renamed to "Content Calendar 2027".
4. **Fewer filled buttons:**
   - In the card, only Add is filled.
   - Checklist, Members, Attachment, section-head buttons, card buttons and the Ask Lead acts are plain.
   - Measured: one filled button in the action row, none in section heads.
5. **Phone dialogs open as bottom sheets.**
6. **The card's address:**
   - Opening a card pushes `#/c/<number>` and keeps `?filter`.
   - Browser Back closes the card, and so does a click on the board outside it.
   - Checked: `#/c/44` → Back → `#/plan`, card closed.
7. **Long labels:** `.props .lbl` ends in an ellipsis.

Quick wins:
- Toasts move to the top while a dialog is open.
- Ctrl/⌘+Shift+Space starts dictation.
- Checklist items reorder with Alt+↑/↓ and by dragging the grip.
- Colour-blind mode is saved in the browser and sits in Settings › Appearance too. Checked: on, reload, still on.
- The About hint is 40 characters.

The 18 missing options:
1. Rename by title: Fix 3.
2. Card address, Back and click outside: Fix 6.
3. Stickers drag on card fronts. On the board, an armed sticker lands with Enter.
4. Dictation:
   - Ctrl+Shift+Space starts it.
   - Its states are No microphone / Not allowed / Failed / Listening → Finish → "No speech-to-text provider".
   - In headless Chromium it showed "No microphone found".
5. Description:
   - Images can be pasted or dropped in.
   - "This card moved to another board…" shows when the card moves while you edit.
6. Agent reply "finished without a comment": an @SEO mention leaves "Finished without a comment. Open the Run". Checked.
7. Focus and arrow keys in the open card:
   - Tab stays inside the open card. Measured: 0 of 80 Tab presses left it.
   - ←/→ step to the previous or next card when focus is on a button rather than in text. Checked: k5 → k6. In the title or a text box they move the cursor instead.
8. Cover › Photos and Background › Photos:
   - They show Searching, results with credits, More photos, "none found" and "couldn't load".
   - The library is the Company's own uploads, labelled as such, with "Unsplash isn't set up on this server".
9. Location search shows Searching…, results, busy and failed states, and the "no place search on this server" note. Checked: "Zamalek" → Searching… → 1 place found.
10. The viewer previews the PDF in a frame (attachment 4 of 4).
11. AI acts:
    - Admins see "Connect one in Providers"; everyone else sees "Ask an Administrator to connect one in Settings › Providers."
    - Settings › Your account › Use AI features turns them off.
12. Votes:
    - "Vote to see the votes" is reachable.
    - Voting settings choose who may vote and whether counts hide.
    - Checked: hidden → after my vote "3" → hide off "3" → Voting off, no badge.
13. Hide checked is saved in the browser, and items reorder (quick win).
14. Colour-blind mode is saved and in Settings (quick win).
15. QR codes:
    - Byte mode, error level M, versions 1–10.
    - Compared module by module with the Python `qrcode` library: 48 of 48 identical (versions 1, 2, 3, 4 and 8, all 8 masks).
    - The card's Share panel draws one with Download.
16. Board stickers: press and hold, then Enter.
17. Email-to-board states:
    - Off for people who can't comment (Nour).
    - "Your account has no email address" (Karim).
18. About is read-only for non-admins, with "No description yet." when there is none.

### B. Found by looking
1. **Nothing scrolls the page:**
   - `html`, `body`, `.app`, `.proto`, `.shell`, `.page` and `.page-body` clip.
   - Popovers focus with `preventScroll`.
   - A popover that doesn't fit below its anchor flips above it. If it fits neither way, it slides up to stay whole. Only a popover taller than the window scrolls inside itself.
   - This fixed one real case: Add › Dates opened from low in the card had Save at y 900.5 in a 900 px window.
   - Measured: page scroll stayed 0 after every one of the 88 panels opened by the role script.
2. **Item due time box:** 120 px wide. It shows "12:00 PM" in full (scrollWidth 118 = clientWidth 118).
3. **Board ⋯ › Settings:** the names wrap. Measured: zero cut with "…" in Settings for all four roles at both sizes.
4. **Switches:**
   - On: a filled track and a dark knob.
   - Off: a 1.5 px outline only.
   - One rule styles every `.switch`, including the Automation rule rows (whose switch had collapsed, so it was fixed).
5. **Phone card:**
   - An open card fills the screen above the tab bar, with a Back arrow.
   - Measured: 390 × 752, with the tab bar showing below.
   - The first build showed a blank screen (the page row was 0 px tall). It was found by screenshot and fixed.

### C. View as
- **Where it is:** at the right end of the screen strip, pinned so it never scrolls away. On a narrow window it comes first, without the names.
- **The roles:** Administrator (Omar), Manager (Mona), Member (Karim), Observer (Nour). The choice is saved in the browser.
- **One table, `GW.can`, decides what each role may do.** Any act a role may not take is stopped in one place, `GW.guard`, which says why in a toast.
- **Measured as each role:**

  | Panel | Who | What shows |
  |---|---|---|
  | Board ⋯ › Settings, Visibility, Custom Fields | Not Omar | read-only with "Only a board Admin can change these settings." |
  | About | Not Omar | read-only |
  | Email-to-board | Karim | the no-email state |
  | Email-to-board | Nour | the can't-comment state |
  | Card | Nour | "You can look at this card…" note; Lead's acts note; "Only board members can comment on this board."; no comment box; item due date refused |
  | Automation rules | Not Omar | 4 of 4 switches disabled; no Create, no Lead box, no Edit; the refusal note |
  | Automation rules | Omar | 1 of 4 disabled (the stopped rule) |
  | Power-Ups directory | Not Omar | no Add / Remove; the refusal note |

### D. Automation
**How to reach it:**
- Work header › Automation: board buttons, the pages, Create a rule, Activity.
- Board ⋯ › Automation.
- Card › Automations › Open Automation.
- List ⋯ › Automation and List ⋯ › Sort › "Sort every day at 09:00".

**What it contains:**
- The 10-item side menu, each page with an empty state and examples.
- Rule rows with on/off, the sentence, runs as, last ran, Edit, Run now, Copy, Log, Delete and the stopped state.
- The editor (trigger › up to 10 actions › review):
  - Its name defaults to the trigger.
  - It covers 18 card events, list triggers, schedules (daily / weekdays / monthly nth / yearly / once, with the Cairo time zone), due-date triggers, and button triggers with 12 icons.
  - Sort takes a second key.
- Card and board buttons, with ready-made ones.
- Reports by email, daily, weekly or monthly, to me or to all members.
- Suggestions, Activity with levels, a filter and Load more, the apps empty state, and feedback.

**The rules really run:**
- Moving a card fires "moved into" and "moved out of" rules.
- Checked: k2 moved into Published was marked complete, got the "@Lead take a look" comment, and two Activity lines.

**"In under a minute":**
- With Lead: type "When a card moves to Published, mark it complete and tell Lead", then Write it, then Save rule. That is one sentence and 2 clicks; the rule reads "When a card is moved into "Published" by anyone, mark the card complete and ask @Lead to take a look."
- By hand: 12 clicks and choices at 1440 × 900, and 13 at 390 × 844.
- The board's last list is called Published. The prototype has no list named Done.

### E. Power-Ups
**What it contains:**
- The header popover lists the enabled Power-Ups, each with a settings gear, plus Add Power-Ups.
- The directory:
  - Featured, Made by gtmworks, Enabled (with count), Custom, and 11 categories.
  - Search, and a detail page with Overview and Back.
  - Add / Remove with a toast and Undo.
- Settings for the 6 built-ins, each with Disable:
  - Card aging: Fade or Wear.
  - Voting: who may vote, and hide counts.
  - List Limits.
  - Custom Fields.
  - Calendar sync.
  - Map.
- 13 outside services, each through gtmworks Connect.

**Live effects, measured on the board:**

| Power-Up removed or added | Effect on the board |
|---|---|
| Map removed | location badges 2 → 0 |
| List Limits removed | "3 / 5" → "3" |
| Custom Fields removed | field badges 3 → 1 (the template badge stays) |
| Card aging added | 4 cards fade to 0.85 / 0.68 / 0.5; Wear changes them to dashed edges |

### Measured touch targets (390 × 844)
On the 9 strip screens in their default state, and on the Automation and Power-Ups pages, every visible button, link and checkbox was counted when it was the element under its own centre. Popovers were not measured in round 3; critique/round-3.md found Labels rows and Cover swatches at 24 px and calendar days at 40 px there (fixed in round 4).

| Where | Result |
|---|---|
| Screens: Chats, Inbox, Plan, Card, Card full, Kanban, dock, ⌘K, Where | 0 buttons or links under 44 × 44 |
| 4 checkboxes on those screens | 16 × 16 drawn, but each sits in a label measured 44 px tall (the whole row is the target) |
| Automation pages and editor step 1, Power-Ups pages and detail | 385 controls (buttons, links, selects, inputs), 0 under 44 × 44. Editor steps 2 and 3 were not reached by that script; critique/round-3.md measured them later: also 0 under 44. |

The header Automation and Power-Ups buttons are hidden on the phone. There they are reached from Board ⋯.

### Still a placeholder
**Outside services:**
- The 13 services wait for sign-in through gtmworks Connect.
- Rule email and report email are not sent.
- "View apps" shows its empty state.

**Media and voice:**
- The photo library is the Company's uploads; Unsplash isn't set up. Stock search was refused for this run, and no photos were made up.
- Dictation ends at "No speech-to-text provider".
- The Automation video overview shows the "isn't reachable from here" note.

**Prototype limits:**
- Scheduled and due-date rules don't wait for real time. In round 3, Run now only really ran the archive command; the sort and due-date commands did nothing (critique/round-3.md). Round 4 fixed it.
- Another board is still only a name.

### How round 3 was checked
Headless Chromium at 1440 × 900 and 390 × 844, by scripts that click like a person:
- **Round 2 run again:** 148 popover states opened, 0 out of the window, 0 clipped, no console errors. It found and fixed the Dates popover that left the window.
- **As each of the 4 roles, at both sizes:**
  - Opened: the card, the item due date, the card's Automation popover, Board ⋯ Settings / Email / About / Visibility / Fields, Automation from Board ⋯ and Esc out of it, the header popovers, and the Power-Ups directory.
  - 88 panels measured: 0 out of the window, 0 clipped, page scroll 0.
  - After Esc, focus returned to Board ⋯.
- **Flows:**
  - Lead writes a rule, then a move fires it.
  - The hand-built rule at both sizes.
  - Each Power-Up added or removed.
  - Dictation, QR, cover photos and location search states.
  - Rename, the card address and Back, colour-blind saved over a reload.
- **Screenshots were looked at.** That is how the blank phone card, the collapsed rule switch, the cut-off "Communication and collaboration" and the hidden View as were found and fixed.

Also checked: List ⋯ rules open the editor with the list filled in, and "Sort every day" adds a rule (7 → 8).

Not checked:
- a real touch device and a screen reader;
- the reduced-motion branch;
- real email, calendar or outside-service sign-in;
- by script: sticker dragging on card fronts, pasting or dropping an image into the description, and checklist drag reorder. The code is in `app/gaps.js`, but no script performed these.
- Alt+↑/↓ checklist reorder.

## Round 4

Brief: `ROUND-4.md`.

New files, each under 1,000 lines:

| File | Lines | What it holds |
|---|---|---|
| `app/fixes-r4.js` | 110 | part A behaviour fixes |
| `app/r4-ui.js` | 65 | shared pieces for the new pages, and the new icons |
| `app/agents-data.js` | 140 | the Agents' memory, routines, tools, learning and holds |
| `app/agents.js` | 172 | the Agents place, an Agent's page, its screen, the look window |
| `app/agent-memory.js` | 100 | Memory and Learning |
| `app/agent-routines.js` | 120 | Routines, for one Agent and for all |
| `app/agent-tools.js` | 64 | Tools, permissions, approval policy, emergency stop, webhooks |
| `app/agent-settings.js` | 114 | an Agent's Settings and Advanced settings, conversation gauges, profiles |
| `app/settings.js` | 102 | the Settings frame |
| `app/settings-company.js` | 154 | the Company group |
| `app/settings-engine.js` | 175 | the Agents and Engine group |
| `app/settings-you.js` | 66 | the You group |
| `app/round-4.css` | 284 | this round's styles |

The lines are long, as in the earlier files. The biggest file is still `app/screens.js` (863 lines).

### A. critique/round-3.md
Fix:
0. **A second press on Create card (Copy, Move, Mirror)** does nothing instead of throwing. Measured: one copy made (18 → 19 cards), 0 console errors.
1. **Run now** runs a scheduled command on its list and a due-date command on the cards it matches. Measured:
   - "Monday sort" turned Brief & Copy from k4, k5, k6 into k6, k4, k5 (plus a copied card).
   - Run again, it says "the list “Brief & Copy” was already in order".
   - "Due tomorrow nudge" says "no open card is due Dec 18, so nothing changed".
2. **Automation and Power-Ups dialogs** are as tall as their page, with a reading column. Measured: the Activity page is 1040 × 504, down from 1040 × 743. The Power-Up detail page shows what the Power-Up adds to a card front.
3. **Button icons** are 40 × 40 squares (measured); the chosen one is filled.
4. **Phone popovers:** Labels rows measure 44 px, calendar days 51 × 44, and Cover swatches have a 44 px minimum.
5. **Activity** is newest first. The warning tag is neutral with an icon, so it can't be read as "waiting on you". "6 cards" is now "3 cards".
6. **An empty button** reads "This button: …".
7. **Lead's rule from a sentence:** when it uses Published for "Done", Review says "There’s no list called Done, so I used Published, the last list on this board."
8. **The compact title band** ends in an ellipsis, and is out of the layout while hidden.
9. **"Card aging is off on this board."** sits on its own line, with Turn it on under it.
10. **Automation's side menu on a phone** fades at its edge and scrolls the current page into view. Measured: Activity at x 151–240 in a 390 px screen.

Quick wins:
- A card rule says why it has no Run now: "No Run now: it runs by itself when a card is moved into “Review”…".
- Load more is a plain small button.
- Rule rows on the phone have their bottom padding.
- The Power-Ups popover ends with "1 more in Made by gtmworks".
- Full-screen Automation, Power-Ups and Settings on a phone show a Back arrow, not ×.

Missing options:
1. **A new board is a real empty board with 6 unnamed labels.** Create › Create board, Copy board and Template all open it; the switcher goes back. Measured: "Untitled board", lists To do / Doing / Done, labels green, yellow, orange, red, purple and blue with no names. Content Calendar comes back with its 6 lists and 10 labels.
2. **Join board** shows for an Observer while Company editing is on. After joining, they can change cards; Undo undoes it.
3. **Copy pressed twice:** see Fix 0.
4. **A bad link** ("www.rs learning.com", "htps://x") says "That doesn’t look like a link…". Plain words still search.
5. **Cover › Photos** has one search box. Measured: 1 input.
6. **Esc in the checklist item composer** gives focus back to "Add an item".
7. **Board mentions** were already working: "@Course" lists the board "Course launch · Dec". Nothing changed.
8. **Two new strip states** under Card open: Edit conflict and Label deleted.
9. **Board ⋯ and every panel** measure 354 px.
10. **The Template panel** has Convert to board.
11. **`index.html?power-ups`** opens the directory.
12. **The Copy action in a rule** has a Board choice and Keep comments.
13. **Run now:** see Fix 1.

Small items:
- The CSV export lists archived cards with Archived = yes.
- Activity filtered to a rule with no runs says so.

False claims: NOTES.md "Round 3" is corrected in place (touch targets, editor steps, Run now).

Found by looking this round:
- **"Open full" on a phone** squeezed the card to 64 px and showed the comments over it. It is now one column, with the comments under the card. Measured: the main column is 390 px, and 1 comment box.
- **A name clash.** My own data first replaced the Team chat's messages, which broke Chats. It was found by the screen audit and renamed `GW.members`.

### B. The Agents
**Where they live.** Agents are a place in the rail, after Chats, not a part of Chats:
- Chats is for talking to them; the Agents place is for setting up who does the work, what it remembers and what it may do.
- On a phone, Agents takes Numbers' tab, and Numbers moves into More. People direct Agents more often than they read Numbers.

**How you reach an Agent:**
- The rail.
- Any face in the right strip: it opens the Agent's card, with Open its page, Talk and Screen.
- Lead's dock: the Agent's name opens its page.
- More › Agents.
- Addresses `#/agents/<agent>/<tab>`.

**Its page:**
- The face (Administrators open the look window from it), name, Main badge, what it does, who made it, its state, and Talk, Stop and Pause.
- Nine tabs, moved with the arrow keys:

| Tab | What it holds |
|---|---|
| Activity | its screen, latest activity, each conversation's gauge |
| Tasks | its board tasks, the swarm switch, merging code changes, blocked-task alerts |
| Files | the Library with Add, New folder, Download and Delete; undoing its file edits; code work |
| Memory | notes and what it knows about each person: Add, Search, Edit, Forget with Undo, Reset; note and people space with meters, the nudge, Company knowledge, the long-term memory choice and its setup |
| Routines | every Hermes schedule (see below) |
| Tools | the emergency stop, connected tools, standing permissions, the approval policy, webhooks, saved site logins, safety and network |
| Learning | the dated journey with undo where Hermes allows, teach it now, skills with pin, bundles, the curator |
| Log | its log lines |
| Settings | identity, standing instructions, personality, model, effort, time zone, voice with Listen and speed, conversations and compression, tools, quick commands, copy, export and danger zone; plus Advanced settings for Administrators |

**What each part does:**
- **The screen:**
  - Wake it goes Waking up, then Awake.
  - Watch opens a large live view: lines load, text types, the cursor moves, and the picture's age ticks.
  - Take control asks first, with "Allow for this session". Done gives control back.
  - When Mona has control, others see "Watching only".
  - Under reduced motion the CSS stops the movement (not checked in a browser).
- **Routines:**
  - Schedules: every hour, day, week or month; once; repeat N times; watch a web address or a script; a script with no Agent; after another routine; a loop in a chat.
  - Catch-up with how late it may run.
  - Per routine: effort, model, tools, skills and work folder.
  - The result goes to the Team chat, a private chat, a card in a chosen list, or an email; failures go to their own place.
  - Run now, Last result, Edit, Delete with Undo; you can also add one with a sentence or from a blueprint.
- **Emergency Pause:**
  - Pause holds the Agent and its routines; its face reads Paused in the strip, the list and the page head. (critique/round-4.md found Latest activity still said "Working now" and the screen kept typing; fixed in round 5.)
  - Stop ends the current run. "Pause every Agent" has Undo.
- **Advanced settings:** search, edit in place, "Apply to every Agent", and the held and list rows read-only.
- **Profiles:**
  - Make a copy: the routines come over switched off.
  - Export an Agent as a JSON file with no keys.
  - Import a team (3 Agents in the demo file) and Export the team.

**The nine deliberate holds** are read-only rows with their written reason: memory and skill write approval, where commands run, the browser toolset, per-app tool filters, the Bot Room, text-to-speech files, messaging channels, desktop surfaces, and installing plugins. Unattended approvals is also shown held, because the Engine holds it.

**Measured in the browser:**

| Action | Result |
|---|---|
| Add a note | saved |
| A note with a secret | refused |
| Forget, then Undo | 4 → 3 → 4 notes |
| Reset | 0 notes |
| "leads summary every day at 8 in the morning" | Every day at 08:00 |
| A routine sentence with no time | says when it should run |
| A watch routine with no address | refused, then saved with one |
| Pause | Paused on the page and in the face strip; Resume |
| Wake it, then Take control, then Done | worked |
| Look colour | changed; Esc returns focus to the face |
| Make a copy | "Copywriter 2", with its routines off |
| Renaming an Agent to “Lead” | "Another Agent is already called Lead." |

### C. Settings
**The sections.** 21 sections in three groups: Company, Agents and Engine, and You.
- **Who sees what:** the rules in AGENTS-HERMES.md 1.3 decide who sees each section; "Engine logs and system" and Backups need the install owner.
- **Measured per role:** Administrator 21, Manager 17, Member (Contributor) 15, Observer (Viewer) 7.
- **Read-only parts:** where a Role may only look, there is a Read only chip and a note.
- **A refused section:** "Providers isn’t open to your Role, so Settings opened this page instead."
- **Leaving with unsaved changes:** "Save or discard your changes first", with Save, Discard and Keep editing. (In round 4 this only worked when the field was left before the click; real typing lost the click. Fixed in round 5.)

**Find a setting.** It searches section names, groups and every control a section declares. A section the Role can't open never shows.
- Measured: "fallback" finds "Fallback model · Providers" and jumps to it, highlighted.
- As Observer, "key" finds only "Keyboard shortcuts · Your account".

**From TRELLO-GAPS.md "d/workspace":**
- Settings › Company: who may create and delete boards, the most open a new board may be, inviting outsiders, a join domain, Company details (website, description, logo slot), and the Company-wide AI switch.
- Settings › Members: join requests, Last active and Boards (n) per member, Deactivate, and Leave Company.
- Settings › Plan board: export with attachments.

**Also built:**
- Skills page and Skills hub, with the install check, in Learning.
- Custom endpoints and local models, the video backend and model, Mixture of Agents presets, sub-agents and where sub-tasks go, and account-limit meters, in Providers.
- Insights in Usage: tool-use bars and busiest hours, with numbers on hover and a table view.
- Engine logs, doctor, security audit, prompt size, hooks, pairing a device and training data, in Engine logs and system.
- State snapshots, in Backups.
- Editors and the API, and the Plugins catalogue (held, with the reason), in Apps.

### Still a placeholder
**Outside services that can't be reached from here** (each says so):
- Hindsight, Honcho, mem0 and Supermemory.
- An MCP server's Test.
- A custom endpoint's model list.
- Webhooks: they don't receive calls.
- Provider sign-in codes.
- Emails.

**Simulated:**
- The Agent's screen is drawn, not streamed.
- Compress, Roll back, Review changes, the doctor and the audit show plausible results but don't run.

**Shown only as a note:**
- The Library and Activity log pages: each Agent's Files and Log tabs stand in for them.
- The Engine slash commands in the composer (AGENTS-HERMES.md 1.6): this round did not touch the composer.

### How round 4 was checked
Headless Chromium at 1440 × 900 and 390 × 844, by scripts that click like a person. Console errors: 0 in the final runs.

**New pages, as each of the 4 roles at both sizes:**
- 202 measured views: the Agents list, all 9 tabs of Lead, Advanced settings (Administrator), and every Settings section that role can see.
- 0 left the window, 0 scrolled the page, 0 controls under 44 × 44 on the phone.
- 38 views are flagged only for page-head labels hidden on the phone for screen readers. No real text is cut.

**Older work:**
- The round-2 popover run opened 150 popover states (the review's re-run got 147; the misses are clicks landing while a popover closes): 0 out of the window, 0 clipped. 5 clicks fell while a popover was closing.
- The screen audit kept the type scale at 11, 12, 13, 14 and 20 px (16 on the phone title), and orange only for "waiting on you".
- On the phone, 4 checkboxes are 16 × 16 inside labels 44 px tall (5 after the last Open full change: the Complete box under the card).

Not checked:
- a real touch device and a screen reader;
- the reduced-motion branch in a browser;
- real outside services.

## Round 5

Brief: `ROUND-5.md`.

New files, each under 1,000 lines:

| File | Lines | What it holds |
|---|---|---|
| `app/r5-pages.js` | 70 | the container rule; Settings, Automation and Power-Ups as pages |
| `app/r5-fixes.js` | 167 | the rest of critique/round-4.md |
| `app/places.js` | 170 | Activity log, All conversations, Files, a routine's run page, the file preview, Import a board |
| `app/convo.js` | 80 | Engine commands, the conversation shelf, Retry, Undo, Queue, Steer |
| `app/numbers.js` | 42 | Numbers |
| `app/views.js` | 177 | Table, Calendar, Timeline, Dashboard, Map |
| `app/home.js` | 105 | Boards home, templates, Create board, Create with AI |
| `app/search.js` | 79 | the Search page |
| `app/account.js` | 74 | notifications, My cards, My activity, Company views |
| `app/round-5.css` | 250 | this round's styles |

### B. One container per idea: the rule
- **Page:** a place you go to and stay. It has its own address and, when it holds several parts, a side menu.
  - Examples: Agents, Settings, Automation, Power-Ups, Numbers, Activity log, All conversations, Files, Search, Boards home, My cards.
  - Back returns to where you came from.
- **Side panel:** one object's details while its list stays in view: the card, the Kanban task, Lead's dock.
- **Popover:** choices anchored to the control that opened them; a click outside closes it. Examples: the board ⋯ and list ⋯ panels, filters, pickers, the bell.
- **Dialog:** one short task that blocks until it is done, sized to its content. Examples: confirms, Create board, Create with AI, Import a board, the look window, the screen viewer, Rename this chat, Lend your Chrome, keyboard shortcuts.

**Where the rule changed things:**
- **Settings, Automation and Power-Ups were wide dialogs; they are pages now.**
  - Their side menu sits on the left, and the content column is capped at 760–1040 px.
  - Esc steps back inside them (editor → list, detail → directory, section → list on a phone) and never throws you out.
- **One setting, one place:**
  - An Agent's model lives on its Settings tab. Providers › Each agent shows it with "Change on {Agent}’s page".
  - Colour-blind mode lives in Settings › Appearance. Board ⋯ › Labels, the card's Labels, Your account and Plan board show its state with a link there.
  - Notification preferences live in Settings › Your account; the bell's Preferences goes there.
- **Measured:**
  - Settings › Members renders as a page at 1440 with the nav at 220 px.
  - Esc on a phone section goes back to the list.
  - The Providers page shows 4 "Change on …" links.

### A. critique/round-4.md
Fix:
1. **Members:** below Administrator, an Administrator's role can't be changed, and Administrator is never offered. Measured as Manager: no select on Omar's row, and Karim's offers Viewer / Contributor / Manager.
2. **A Viewer sees only the Agents they work with.** Measured: 1 tile. `#/agents/ads/memory` shows "You don’t work with this agent. Ask a Manager for access."
3. **Talk** is hidden below Contributor; **Run now** below Manager (both measured).
4. **The save guard catches real typing.** Measured with typed text: the save bar shows while typing, clicking Members brings "Save or discard your changes first", and Discard keeps the old name.
5. **Pause:**
   - The page now says "Paused by Omar · just now. Nothing new starts until it is resumed."
   - The screen sleeps, and Stop is hidden.
   - Undo restores the earlier state.
6. **The hero line** no longer repeats the role. On a phone the page-head name is hidden; the top bar shows it.
7. **The emergency Pause** is an outlined danger button, filled only while the Agent is Working.
8. **Stop** shows only while the Agent is Working.
9. **Advanced settings have ranges.** Measured: 5000 → "Compress when the context is this full: must be between 0.5 and 0.95. It stays 0.85."
10. **Selects** take their content width; the Apps, Learning and Numbers filters sit in one bar.
11. **Find a setting reaches Agent pages.** Measured: "webhook" finds 4 results (Webhooks · {Agent} › Tools) and jumps there. The query clears when Settings closes.

Quick wins, all done:
- The Agents list uses the width (up to 1240 px).
- The screen's typed line fits its text.
- Bundles turn their skills on.
- The vault asks for site, user and password, and offers 1Password.
- Usage has a Per day table.
- Tools’ keys show "Where to get it" and whether an Agent still has the key.

**Missing (AGENTS-HERMES.md part 1), now with a home:**
- Engine slash commands: Chats › Commands lists 103 commands by Role. A locked command names where it lives in gtmworks; one with no home says why. Sending a command your Role can't use explains why instead.
- Library: Files.
- Activity log.
- Numbers.
- All conversations.
- A routine's run page.
- File preview, and files of an Agent's conversations.
- The app sheet: the install's own app guide, Replace values, Needed to connect.
- Providers: Display name with Save name, Name in the agent engine, Models it offers, Place.
- The install owner's Update now banner.

**Partly (AGENTS-HERMES.md part 1), now complete:**
- Sort and filter on Settings › Agents and on Skills.
- The Missing Agent state, with Restore and Remove.
- Voice errors: no ElevenLabs key, no OpenAI voice list, Engine down.
- Per-Agent sign-in and Remove on the app sheet.
- MCP "Who gets access", and Test lists the tools.
- Add account and Try again on the Providers banner.
- Replace key and Remove on speech-to-text.
- Skills reach "On {n} of {m}".
- "Waiting on you" in Numbers.

**Part 2, now with a home:**
- Retry, Undo, Rename this chat, Queue, Steer, /bg and /btw.
- The to-do list and goal on the conversation shelf.
- Import from Claude Code or Codex in All conversations.
- The live list of running sub-agents and processes, with Stop.
- Suggested routines.
- Run history on the run page.
- Lend your Chrome (a dialog with steps).
- Egress and blocked-site lists you can edit.
- The wake word in Your voice.
- Hooks you can switch and add.
- Saving trajectories really switches.

False claims: the four lines in "Round 4" are corrected in place.

### C. The last screens
**1. The board's other views** (Work › Plan › the view button), kept for each person, with Map only while its Power-Up is on. Arrow keys, Home and End move in the menu.

| View | What it does |
|---|---|
| Table | sort; drag or Alt+↑/↓ to move a row; complete; List moves the card; Labels, Members and Dates open their popovers; floating Add for a card or list |
| Calendar | Month or Week; month picker; Previous, Today, Next; Sync to personal calendar; cards and checklist items on due days; drag or Alt+arrows move the due date, and the start by the same amount, with Undo; + Add a card due at noon; "n more" / "Show fewer" |
| Timeline | Day, Week, Month, Quarter, Year; group by List, Members, Labels or None; Today; step; "from to to"; drag a bar or an end; complete; "Not scheduled" per group; Add a card with its dates |
| Dashboard | 4 starting tiles; Bar, Pie or Line; up to 12; Edit and Delete with Undo; due groups (Complete, Due soon, Due later, Overdue, No due date, Unassigned, Other); "Displaying n out of m"; a table view per tile |
| Map | Street or Satellite; Add card at the centre or by pressing the map; full screen; zoom; drag, wheel and keys; "n cards on the map · m with no location" |

Workspace views (Table and Calendar across boards) are under You › Company views.

**2. Boards home, templates and search:**
- **Home:**
  - The side menu: Home, Boards, Templates; Company, with Boards, Views, Members, Settings and Export; You; install-owner links.
  - Popular templates you can dismiss; Up next; Starred; Recently viewed.
  - Boards with Sort by and Search boards; collections you can make, rename and delete; closed boards you can reopen or delete; private boards offer Ask to join.
- **Templates:** a gallery of 10 ready templates with categories, Use template and Show on Home.
- **Create board:** a dialog with 10 colours and 4 gradients, a live preview, title, Company, visibility (limited by Settings › Company › Boards) and a template with Keep cards.
- **Create a board with AI:** describe, Generate, a proposed board, then Create, Try again or Discard.
- **Export every board:** JSON or CSV, with attachments, and past exports.
- **Install owner:** Guests, Reported content and Create Company.
- **Search:**
  - Search words, with clickable help.
  - Filters: boards, closed and archived, starred only, descriptions, sort, and Clear all.
  - Saved searches.
  - "Not understood, so left out"; at most 500 characters and 20 terms.
  - The top search box offers "Search everything for …".

**3. Notifications:**
- **The bell:** filters (All, Mentions, Comments, Added to me, Due dates, Card changes, Boards), grouped by board, Only unread, mark read, Mark all as read with Undo, and an invitation with Join board.
- **Settings › Your account:** desktop and phone push (on iPhone, add gtmworks to the home screen first), email Instantly / Periodically / Never, and topics, with created, moved and archived as separate topics.

**4. Account pages:**
- **My cards:** keyword, board, sort, status, dates, active, Clear.
- **My activity.**
- **Company views:** Table or Calendar, boards All / None, due, Show completed.

**5. The other pages:**
- **Numbers** is a marketing dashboard. It has:
  - the period and the business line;
  - leads, cost per lead, course sales and published;
  - leads per day, by channel and the content pipeline, each with a table view;
  - Waiting on you;
  - the Agents' work with See usage;
  - what the Agents did this week.
  - Sources are named, and Google Ads is honest about its missing sign-in.
- **Activity log:** Who (Everyone, People, Agents, Everything about an agent, gtmworks), Kind, Period (including a chosen range), search, Show everything, Older entries and Back to the newest, and links to the thing.
- **All conversations:**
  - Current / Archived / Both with counts; search; Status and Agent filters with chips and Clear; Sort by Updated, Created or Tokens.
  - Select several, Select all shown, Archive or Restore selected.
  - On each row: Archive, and a ⋯ menu with Export, Open in new tab, Copy link and Delete (confirm). Show more at the end.
- **Files:** kinds, source, Agent, search, and per file Download, Copy, Go to the conversation or task, and preview.
- **Import a board:** a JSON file up to 32 MB; match each person to someone in the Company, a Guest or a name only; an optional key and token; a report of what came in.

### Still a placeholder
- Search covers Content Calendar's cards; the other boards are names only in this prototype.
- Numbers, the Activity log and Files show sample figures and lines, labelled by their sources.
- The Map is drawn, not tiled from a map service.
- Import reads a sample file.
- Push needs a real browser permission.

### How round 5 was checked
Headless Chromium at 1440 × 900 and 390 × 844, by scripts that click like a person. Console errors: 0 in every final run.

**Every new screen, as each of the 4 roles at both sizes, 320 measured views:**
- Covered: Home (with Boards and Templates, plus Export, Guests, Reported content and Create Company for the Administrator), Search, My cards, My activity, Company views, Numbers, the Activity log, All conversations, Files, a run page, Chats, Agents and its Routines, the 5 board views, Automation, Power-Ups, every Settings section the role can see, the bell and the Create board dialog.
- Results: 0 out of the window, 0 page scroll, 0 controls under 44 × 44 on the phone.
- 40 views are flagged only for page-head words hidden on the phone for screen readers.

**Older work:**
- **The round-2 popover run:** 147 popover states opened, 0 out of the window, 0 clipped. The misses are clicks that land while a popover closes, the same as before.
- **The screen audit:** type sizes still 11, 12, 13, 14, 16 (phone title) and 20; no horizontal overflow.
- **Round 4's Agents check:** its Agent tabs pass; its Settings rows now run in the round-5 check, because Settings is a page.

**Bugs found while checking, and fixed:**
- The Table view's outer box took the table's 880 px minimum.
- Numbers' period was hidden on a phone.
- Two pages ignored their defaults when opened from an address.
- Settings' search box stopped answering once Settings became a page.

Not checked:
- a real touch device and a screen reader;
- the reduced-motion branch in a browser;
- real outside services.

## Round 6

Brief: `ROUND-6.md`. It fixes every item of `critique/round-5.md` (What a 10 needs, Fix, Quick wins, Missing, False claims). No new screens.

New files (line counts from `wc -l`):

| File | Lines | What it holds |
|---|---|---|
| `app/r6-views.js` | 65 | the filter in the address (`?filter=`), read on load and kept in every view, with "Showing n of m cards" and Clear |
| `app/r6-viewer.js` | 48 | the Viewer rule in one place: `GW.viewerScope` narrows every store of Agent work with `GW.mayWork` |
| `app/r6-detail.js` | 67 | phone page heads; run history from the schedule; the phone Calendar's "Add a card" |
| `app/r6-convo.js` | 168 | the private conversation page, the new-chat page, real message actions |
| `app/r6-sidebar.js` | 176 | the Chats side panel: folder picker, projects, groups, view options, Customize, Updates window, Compare layouts, accounts |
| `app/r6-kanban.js` | 119 | Kanban task actions with Undo, and the task window's buttons |
| `app/r6-toasts.js` | 100 | the router for every old toast-only button; a real Share popover |
| `app/r6-lead.js` | 73 | Lead's next step on Numbers; a sentence through Lead on Map, Calendar and Timeline |
| `app/round-6.css` | 148 | this round's styles |

Existing files changed in place, each still under 1,000 lines: `views.js` (184), `places.js` (172), `numbers.js` (42), `convo.js` (77), `screens.js` (865), `automation.js` (269), `card-pops.js` (459), `card.js` (503), `index.html` (198).

### A. Breaks
1. **Map pins.** Map positions live in `GW.cardPlaces`; `GW.places` stays the Location picker's list. A card whose Location is set in the card window is placed too.
   - Measured: "2 cards on the map · 14 with no location" and 2 pins; after setting a Location on one more card, 3 and 3.
2. **Calendar "+ Add" on a day.** The new card gets a real detail (`GW.card.d(id)`); every read of `GW.cardDetail[id]` that could miss is guarded.
   - Measured: a card added on Dec 22 shows on Dec 22, the Calendar keeps drawing after Next, 0 console errors.
3. **`?filter=` everywhere.** Choosing a filter writes it to the address (`#/plan?filter=label:reel+label:qa`); Clear removes it.
   - Measured with `#/plan?filter=label:excel` at both sizes: every view shows "Showing 4 of 16 cards"; Table 4 rows, Calendar 2 cards, Timeline 2 bars, Dashboard "Displaying 4 out of 17 cards", Map "1 card on the map · 3 with no location".

### B. The Viewer rule, in one place
- `GW.viewerScope(fn)` runs a screen with the Agents, conversations, Library, Activity log, Inbox and Kanban tasks narrowed by `GW.mayWork`. It wraps the screens Chats, Inbox, Kanban, Search, Numbers, Activity log, All conversations and Files, the Agent strip, the drawer and ⌘K. Numbers filters its rows (and Lead's next step) with the same `GW.mayWork`.
- Measured as Nour (Viewer): Copywriter, Ads Analyst and SEO Writer are named 0 times on Chats, Inbox, Kanban, the Plan board, Agents, Numbers, Activity log, All conversations, Files, Search, Home, My cards, Settings and ⌘K. As Karim (Member) they appear (e.g. All conversations: Copywriter 3, Ads Analyst 2, SEO Writer 2).
- A Viewer archives or selects only conversations they started. Measured as Nour: 1 Archive button (her own "What the course page should say"); "Select several" offers only her row.

### C. Frames and hierarchy
- **One page frame:** every page is a 1,240 px column centred in the page; pages with a side menu keep the menu inside it. Measured at 1440: Home, Templates, Search, Numbers, Activity log, All conversations, Files, a run page, My cards, Company views, Agents, an Agent, Automation, Power-Ups and Settings all start at x = 108 and end at 1348, under a 44 px head.
- Templates and Boards sit on the page, with no box around the gallery.
- **Phone page heads:** a title the top bar already shows is hidden; a head left empty is hidden; a subtitle gets its own line.
- **Map:** soft land, light streets, no river; 16 : 7, at most 440 px tall.
- **Dashboard:** two columns at 1440, one on a phone; "Add tile" is a dashed tile in the grid; the line chart's labels stay whole (0 SVG labels cut in the walk).
- **Calendar head:** the month shows once (the picker).

### D. Detail
- **Timeline:** today is a line under the header and a bold date in it; a bar that started earlier keeps its title and starts with ‹; on a phone every second day is labelled and the days next to today are skipped.
- **All conversations:** a two-line row (title and meta left; time and status right); on a phone Archive is in ⋯.
- **Run page:** Earlier runs come from the schedule, newest first, without the run shown above. "Newsletter draft" (Wednesdays 16:00) shows Dec 9, Dec 2, Nov 25 and Nov 18 at 4:00 PM.
- **Commands:** every `/command` in monospace on its own line, its description in the body face under it, wrapping instead of "…".
- **Rules:** "Rules have no Run now…" is said once, under the page's sentence.

### E. Missing homes
- **Private conversation page** (`#/conversations/<id>`): head ⋯ (Rename this chat, Copy session ID, Copy link, Export, Open the Agent's page, Archive, Delete); "Your prompts" on the right (a popover below 1,100 px); permission cards with Allow once, Always allow and Deny; Rerun from this prompt; Retry and Undo in the reply's ⋯; Queue and Steer while it works, with the queue listed and removable. A conversation row (sidebar or All conversations) opens it.
  - Retry, Undo, Rename, Queue and Steer left the shared Team chat; typing `/retry`, `/undo`, `/title`, `/queue` or `/steer` there says so and opens a new private conversation.
  - Measured: Allow once on "Rewrite the course landing page" runs and adds the reply; a queued message is sent when the run ends; Rerun from the first prompt leaves 2 turns.
- **New-chat page** (`#/chat/<agent>`): the Agent picker, four suggestion chips per Agent, and "Continue from Claude Code or Codex" (a dialog of found sessions). Sending opens the new private conversation.
- **Folder picker** from Projects "+": Whose work folder, Where you are, Folders, Open as a project, Close.
- **Sidebar:** projects fold open with their conversations and "Older ones are in All conversations"; hidden projects sit under "Hidden · N" with Show; the Updates window (release notes, the server command for an Administrator, Hide until the next version, Reload); Compare layouts (Original ⇄ Agent first) in More; Customize the sidebar (show, move up and down, More "always at the foot", More and Conversations can't both be hidden).
- **Switch accounts:** the You menu lists the accounts on this browser, Add another account, Log out (a confirm, then a signed-out screen) and Log out of all accounts.
- **View options:** Sort, Group and Filter really sort, group and filter; a "Filtered · N hidden" line clears the filter. Measured: Group by Agent gives Lead, Copywriter, Ads Analyst, SEO Writer; filtering out Lead gives "Filtered · 4 hidden".
- **Mark all as read** clears the unread dots and count, with Undo (2 → none).
- **Kanban task actions** move the task, each with Undo. Measured on t2: Specify → Todo, → Review → Review, Block → Blocked, Unblock → back to Review, Archive → archived, Undo → restored; Decompose adds 3 tasks to Triage; Complete asks for a line, then Done. End run and Delete confirm first.
- **Toast-only buttons:** every `toastArg` button goes through one router (`r6-toasts.js`). It either does the job or is an outside link that says where it goes; anything else logs "toast-only:" to the console, which the walk counts.
  - Measured by opening every popover and screen: 96 reachable toast-only buttons before, 8 after; all 8 are routed.
  - Measured over the 124 fixed strings in the code: 108 routed, 6 outside links ("…in a new tab", "We emailed…"); the other 10 are not button texts (regex source in `r6-kanban.js` and `${…}` templates whose real values match a route).
  - The Share popover is rebuilt with real role selects, invitations, the invite link, visibility, join requests, Invite as a guest and Leave board.
  - Downloads are real files (`GW.download`).

### F. Innovation
- **Numbers acts:** each of the 4 tiles carries Lead's next step, worked out from its figures (e.g. "Cost per lead rose 22 % on Meta. Pause the 2 weakest ads (EGP 112 a lead)?"). Approve puts it in Inbox › Done with Lead on it; Decline sets it aside; both have Undo. A Viewer reads it without the buttons.
- **A sentence through Lead** on Map, Calendar and Timeline. Lead lists the change card by card, then Apply, then Undo.
  - Measured: "move all reels one week later" lists 2 cards (Dec 19 → Dec 26, Dec 28 → Jan 4); "move reels 3 days earlier" moves "VAT deadlines reel" from Dec 28 to Dec 25 and Undo puts it back; "put all excel cards in Maadi" on the Map gives 5 cards on the map; "make it nicer" gets a hint on what to say.

### G. How round 6 was checked
Headless Chromium at 1440 × 900 and 390 × 844, by scripts that click like a person.

**The overlap test:**
- What it counts: two visible text runs from different elements, in the same layer, whose boxes overlap by more than 2 px each way. Boxes are cut to the part you can see (scrolling ancestors, "…" truncation, closed sections).
- It also counts chart labels cut by their SVG.
- It went red before it was trusted: a word planted over the Activity log's first line was caught.

**The walk:**
- All 4 roles at both sizes: 552 states.
- It covers every page, the private conversation page, the new-chat page, ⌘K, the 6 views with `?filter=label:excel`, the Lead sentence on Calendar and Map, the board menu, the filter and Share popovers, the Chats panel's popovers and dialogs, the You and More menus, the Kanban task actions, Automation, Power-Ups, every Settings section the role can see, the bell and Create board.
- First run: 116 states flagged, 543 overlaps.
  - Most were the test reading truncated or folded-away text; that was fixed in the test.
  - The real ones were fixed in the app:
    - Settings › Agents rows squeezed on top of each other on a phone;
    - short dialogs opening half off the left edge on a phone (Create board, the folder picker, Customize, the Updates window);
    - the Files subtitle running off the phone;
    - the Calendar's day "+" cut on a phone (it is one "Add a card" there now);
    - map pins, Calendar chips and folder crumbs under 44 px.
- **Final run: 552 states, 0 flagged — 0 overlaps, 0 out of the window, 0 clipped, 0 under 44 × 44 on the phone, 0 page scroll, 0 console errors or warnings.**

**The round-2 popover run:**
- 148 popover states opened, 0 out of the window, 0 clipped, no console errors.
- The 6 misses (the card's member and mention popovers, Add to card › Labels and others on the phone) open when clicked by hand. They are clicks landing while a popover closes, the same as before.

**False claims in "Round 5", corrected:**
- The two line counts are fixed in place (70 and 250).
- These were false at the end of round 5, and each is true now as measured above:
  - the Map count;
  - Calendar "+ Add a card due at noon";
  - "A Viewer sees only the Agents they work with";
  - Part 2's Retry / Undo / Rename / Queue / Steer "with a home";
  - "fix what overlaps".

Not checked:
- a real touch device and a screen reader;
- the reduced-motion branch in a browser;
- real outside services (downloads and new tabs were triggered, not opened).

## Round 7

Brief: `ROUND-7.md`. It fixes every item of `critique/round-6.md`. Roles came first, and each role fix was proved by acting as the wrong role.

New files (line counts from `wc -l`):

| File | Lines | What it holds |
|---|---|---|
| `app/r7-roles.js` | 46 | sign in as a person (with their password); Export and the install-owner pages for Administrators; the Viewer's Kanban |
| `app/r7-ui.js` | 28 | one home for Kanban actions; the phone board head (Clear chip, Tell Lead sheet); the phone conversation head |
| `app/r7-board.js` | 164 | bulk actions; every listed key by `e.code`; right-click; edge scroll; saving and error states; Show on Home; Ask to join; the card embed page |
| `app/r7-convo.js` | 153 | the private conversation page's cards, Details, shelf, floating box, Edit, queue, `@` and `?`, Export; the new-chat page; the bell |
| `app/r7-pages.js` | 91 | Company visibility and deletion; invite by email; the account page's switches, cookies, tokens, Labs, privacy; Guests split; Help; the held note; the Settings fixes |
| `app/r7-hermes.js` | 143 | every row of AGENTS-HERMES part 2 with its home, and Settings › "Everything the Engine can do" |
| `app/r7-innov.js` | 77 | Create a board with AI reads the description; one sentence makes several changes |
| `app/r7-guard.js` | 61 | the permission table, and every guarded action behind it (loaded last) |
| `app/round-7.css` | 105 | this round’s styles |

### A. Roles: guard the action, not the button
- **The guard:** `r7-guard.js` holds one table: 364 actions, each with its permission (board edits, board admin, Automation, Power-Ups, invite, Contributor, Manager, Administrator, or "own" for a private conversation). Every action in the table is wrapped inside `GW.acts`, so a click, a key, ⌘K, a drag, the right-click menu and a direct call meet the same check and the same refusal.
- **The other paths:**
  - Popovers that edit cards refuse however they are opened.
  - Board drag refuses below Contributor.
  - Kanban Shift+←/→ refuses for a Viewer.
  - The Plan keys `, . < >` refuse without edit rights.
- **Disabled controls:** a control the role can't use is drawn disabled, with the reason as its title.
- **Switch accounts:** `GW.signedIn` starts as `[GW.me]`.
  - Switching or adding an account asks that account's password and signs in as that person. It never raises your own role.
  - The prototype's passwords are the first name and `-2026`, and the dialog says so.
  - Measured as Karim:
    - the You menu lists only "karim";
    - a wrong password leaves the role at member and shows "That password doesn't match";
    - `omar-2026` signs in as Omar (role admin), and the list becomes karim, omar.
- **Ownership for every role:** `GW.ownConvo = c => (c.by || 'omar') === GW.me`. Measured as Karim on Omar's c3:
  - no composer;
  - 0 permission buttons;
  - the read-only line;
  - the head menu without Archive or Delete.
- **Home › Export:** measured as Karim, it shows "Only an Administrator can export every board."
- **Kanban for a Viewer:** a task the Viewer can't see is not opened. On a task they can see, measured on t1: no ⋯ actions, no Actions section, no comment box.
- **The two crashes:**
  - Clicking "Observer · Nour" in the View-as strip on `#/chats`: 0 errors, and the panel shows 1 Agent.
  - Opening `#/kanban` as a Viewer: 0 errors, no task open.

**Leak test.** This is the new role test.
- What it does: as each role, at both sizes, it calls every guarded action the role lacks, directly. It also tries the other ways in: N then Enter; `.`; L; 1; Ctrl+V; Ctrl+X; C; D; M; S; T; Space; R; Shift+Z; a real mouse drag; right-click then an action; ⌘K "New card in Triage"; Kanban Shift+→; Export by its address; switching to Omar with a wrong password; adding Omar's email.
- How it counts: a leak is any change in the app's data fingerprint. The fingerprint covers cards, lists, tasks, conversations and their turns, inbox, board members and settings, share, Agents, memory, Automation, projects, exports, map places, boards, routines, Numbers steps, role and person. Watching a card is personal, so `watch` is left out of it.
- **Measured: 1,398 attempts, 0 leaks, 0 console errors.**
- **It goes red:** with a copy of the guard that keeps the table but wraps nothing, the same test found 588 leaks at 1440 alone (Manager 94, Member 149, Viewer 337 by direct call and 8 by keys).

### B. Philosophy and hierarchy
- **Kanban:** the task window keeps its ⋯ menu; the Actions section that repeated it is gone.
- **One voice:** "Your cards", "Your activity", "Your company views" in the You menu, Home's side menu and Up next.
- **One section style:** Home's sections sit on the page like Boards and Templates.
- **Phone board head:**
  - the filter is the Filter button's count and a Clear chip (an ✕);
  - Lead is a "Tell Lead" button that opens a sheet;
  - on the board at 1440 there is a "Tell Lead" button too;
  - Table, Dashboard, Calendar, Timeline and Map keep the sentence box above them.
- **Measured on a phone with `?filter=label:excel`, where each view's content starts:** Board 161, Table 161, Calendar 219, Timeline 219, Dashboard 138, Map 219 (all under 220). Timeline's "Add a card with its dates" became an icon on a phone.
- **Private conversation on a phone:** one 45 px row (back, face, status, ⋯). "Your prompts" sits inside ⋯.
- **Numbers:**
  - four equal columns at 1440;
  - Lead's step on one line, with Approve and Decline in one row at the bottom of every tile;
  - the reason under "Why";
  - "Show suggested actions" (Your account) hides the steps.

### C. Detail
- **Phone card window:** 0 controls under 44 px at any scroll position (it was 10).
- **The `list` icon** exists.
- **Permission card status:** a conversation waiting on a permission card shows "Waiting on you" in orange (`.ag-state.wait`); "Rewrite the course landing page" is set to it.
- **Dashboard:** bars for categories, with no Line option and old line tiles drawn as bars. The pie uses label-palette steps (blue, green, yellow, orange, purple, sky, pink, lime, red).
- **Reported content:** sorts by real date (Newest first: Dec 15, Dec 12, Nov 28).
- **Plurals:** "1 card", "1 task" in the bulk toasts.

### D. Working homes
- **Search boxes:** every page's search box redraws its page. Measured: Home › Boards "soc" gives 1 tile.
- **Bulk:**
  - Move and Copy open a list picker for all selected cards; Labels opens a label picker; Archive archives each card. Each has Undo.
  - At most 20 cards (Shift+click and Shift+Enter both refuse the 21st).
  - Measured: Move of 2 cards to Published ("Moved 2 cards to Published."); Archive of 1 card (it leaves the board).
  - Kanban bulk: Move, priority and Give to open pickers; Block, Unblock, Complete and Archive act; Delete confirms. Each has Undo.
- **Keys, by `e.code`, measured on a hovered card:**
  - L opens Labels, M Members, D Dates;
  - 2 toggles the 2nd label (Explainer added);
  - R repeats it on another card; Z undoes; Shift+Z redoes;
  - Space puts you on the card;
  - Ctrl+C then Ctrl+V on another list pastes a copy;
  - C archives;
  - `ب` with code KeyF opens Filter (an Arabic layout);
  - also −, S, T and V.
- **The shortcuts switch** is per person and works. It is in the shortcuts dialog and in Settings › Plan board › Your preferences, and the board reads it. These are personal preferences, so they are not guarded.
- **Mouse:** right-click on a card opens quick edit; on a list head, the list menu. Dragging near the board's edge scrolls it.
- **Saving and error states:** the strip's Work › Plan row has Offline, Reconnecting, Refused move, Refused save, Board missing and Failed to load (`#/plan/<state>`). Measured: the Offline banner, the Board missing and Failed to load pages, and a refused move put back with "Moved back: … Mona closed that list…".
- **§5:**
  - Show on Home puts the template first on Home.
  - Ask to join sends a request that appears in Share › Join requests (Approve, Decline), and the tile says "Request sent".
  - `#/card/embed/<id>` is the card embed page.
- **Commands in a private conversation:**
  - picking `/plan` fills the box;
  - `/kanban` typed and sent is refused ("Use the Kanban board.") by the same check as the Team chat (`GW.cmdRefusal`).
- **The private conversation page.** On "Q1 content plan" there are 10 cards: Question, Artifact, Routine created, Task made, App sign-in, Rate limit, Stopped, Not sent, Branched from, Sub-agent. Each acts. The page also has:
  - in the head: the title opens Details, a project chip, and the wake-word ear;
  - in the transcript: Scroll to bottom with a "n new below" count, and Edit (save and rerun) on your messages;
  - above the box: the archived line, and the shelf (goal, to-dos, background jobs with Stop);
  - in the box row: the floating box (Esc docks it), "+" with everything FEATURES lists, mic, Live voice (Mute, Stop listening and send, End), Stop while it works, and Steer (also Ctrl+Enter);
  - "@" references (files, folders, links, images, tools) and "?" Quick help;
  - the queue's Steer with this, Send next, Edit and Remove;
  - "For the rest of this conversation" and "Don't allow" on permission cards;
  - a usage line;
  - Export downloads a Markdown file.
- **New chat:**
  - "What should we work on today?";
  - Agent chips;
  - the five FEATURES chips;
  - Make a new agent shows the ready-made gallery (4 roles);
  - a no-model notice when the Agent's provider has hit its limit (measured on Ads Analyst, OpenAI);
  - a Details panel;
  - Import with "It came from", the sessions found, and a session-file field.
- **Bell:** Mark all read per board, and Show more / Show fewer.
- **Workspace and account:**
  - Settings › Company: Who can find this Company (Private / Public), and Delete this Company (type the name to confirm).
  - Members: Invite by email, with role and a note.
  - Your account: Reduce motion (fades only), Show suggested actions, Marketing emails, Cookie settings, Download your data, Privacy, Board API tokens (shown once, Revoke), Labs.
  - Home › Guests: split into single-board (1) and multi-board (1).
  - Help: "Guide: your first week" and "Contact us".
  - Inbox: one held note for Inbox, Planner and Split screen (decision 0201).
- **Settings:**
  - Find a setting opens the first match on Enter ("webhook" opens Lead › Tools).
  - The Agent Settings tab shows the save bar while you type.
  - Apps with no match offers "Add your own tool".
  - Engine › Open the Engine dashboard opens it.
- **AGENTS-HERMES part 2:** the table has 102 capability rows under 8 headings (the brief said about 110). Every one has a home, listed in Settings › "Everything the Engine can do" with Open:
  - 9 are held, each showing its ADR: 0021, 0036, 0040 (×2), 0042 (×4), 0062.
  - One home was added: Agent › Tools › "Its toolsets" (terminal and processes, code, files, session search, ask the person, web, vision).
  - Measured: the check opens all 102 homes and finds each row's words on screen (102 of 102). With one row's words changed on purpose it reports 101 of 102.

### E. Innovation
- **Create a board with AI:** reads the description. Measured:
  - "A podcast launch with guests and episodes" gives "Podcast launch" (Guest ideas, Booked, Recording, Editing, Published; first cards Guests, Episodes);
  - "Plan our spring webinar series" gives "Spring webinar series";
  - "Hiring a video editor" gives "Hiring a video editor" (Roles, Applied, Interview, Offer, Hired).
- **One sentence, several changes, on every view.** Measured on Table:
  - "give every overdue card to Mona and move it to Review" previews 1 card (Brief & Copy → Review; Mona was already on it).
  - "move all reels to Scheduled and add the label Launch" previews 2 cards (→ Scheduled · +Launch).
  - "give Karim's cards to Nour and move them one week later" previews 3 cards (e.g. Karim · Dec 28 → Nour · Jan 4).
  - Apply and Undo each restore lists, people, labels and dates.
- **An approved Numbers step shows its progress** on the tile (e.g. "Lead paused 2 ads · CPL EGP 58 since"), with In Inbox and Undo.

### F. How round 7 was checked
Headless Chromium at 1440 × 900 and 390 × 844.

**The walk (`r7walk`):** round 6's walk, extended.
- Added states: the plan states, the embed page, new chat for Ads Analyst, conversation Details, the Tell Lead sheet with a preview, the bell's Show more, the shortcuts dialog, the sign-in dialog.
- Every scrollable panel in every state is audited at each scroll position (up to 8 positions, 4 panels a state).
- The overlap test now leaves out text covered by an opaque element, such as the card's sticky band.
- **It still goes red:** a word planted over the Activity log's first line is caught.
- Bugs it found and that were fixed:
  - the Clear chip over the board name on a phone;
  - the board pager under the filter banner;
  - two name clashes (`GW.joinReqs`, Company vs board; `GW.accounts`, providers vs accounts — renamed);
  - the Kanban task menu with no task;
  - Apps' category buttons squeezing their labels on a phone;
  - phone targets under 44 px (the filter's Activity row, title pills, Numbers' Open links).
- **Final run: 1,393 states (all four roles, both sizes, with scroll positions), 0 flagged: 0 overlaps, 0 out of the window, 0 clipped, 0 under 44 × 44 on the phone, 0 page scroll, 0 console errors.**

**Every route as every role (`r7addr`):**
- 48 routes, both sizes.
- (a) Switching role by the View-as strip's button on every route: 384 switches.
- (b) Opening every address fresh as every role: 384 loads.
- **Measured: 768 states (384 switches, 384 fresh loads), 0 flagged, 0 overlaps, 0 out, 0 clipped, 0 under 44 px, 0 page scroll, 0 console errors.**

**Older checks:**
- The round-2 popover run: 148 popover states opened, 0 out, 0 clipped, no console errors.
- Its 6 misses are clicks that land while a popover closes or under the card window. Card templates, the member card, mentions and Add to card › Labels open when clicked by hand.

Not checked:
- a real touch device and a screen reader;
- the reduced-motion branch of the operating system (the in-app Reduce motion switch was checked by its class);
- real outside services (downloads, new tabs and the file pickers were triggered, not completed);
- copy-paste with the system clipboard (the board's Ctrl+C/V uses its own clipboard).

## Round 8

Brief: `ROUND-8.md`. It fixes every item of `critique/round-7.md` under gtmworks's own role rules (top of `ROUND-8.md`). Every figure below was measured on 2026-12-17, in headless Chromium, on the final code of this round unless the line says otherwise.

New files (line counts from `wc -l`):

| File | Lines | What it holds |
|---|---|---|
| `app/r8-roles.js` | 118 | the person on every surface: per-person Inbox and bell, addressed approvals, the sidebar ⋯ by owner, the Viewer's read-only Team chat, and personal colour-blind mode, project folding and board stars |
| `app/r8-ui.js` | 38 | Numbers' answer buttons named by their step; the prompt rail from 3 prompts; full words for any control whose label is cut |
| `app/r8-convo.js` | 78 | `/loop` and `/plan`; "tasks done"; Connect a new tool; Add a link instead; Team chat starters; "Ads Analyst can't start" |
| `app/r8-pages.js` | 64 | the bell's "Mark this card read"; Settings › Providers › Where sub-tasks go; Your account › Your webhooks |
| `app/r8-innov.js` | 91 | Lead's sentence archives, labels by person and adds checklists; it says what it can do; the AI board takes its lists from the description |
| `app/round-8.css` | 30 | this round's styles |

`app/r7-guard.js` grew to 107 lines (guard by default).

### A. Roles: guard by default
- **The rule.** Every `GW.acts` action needs a permission unless it is on one named allowlist. The allowlist has two groups in `r7-guard.js`:
  - navigation and panels (open, close, cancel, view, filter, copy, export what you can see);
  - your own things (account, notifications, preferences, stars, watches, saved searches, your webhooks).
- **The counts.** Measured at load:
  - 914 actions, of which 414 are allowlisted and 508 guarded;
  - any action that isn't listed needs a Contributor or above;
  - the higher ones are named, by the rules: board Admin, Administrator, Manager, vote, comment, the comment's author, "answer" (approvals) and "own" (private conversations).
- **Join board.**
  - A Company Viewer gets no button, and a direct call answers "A Company Viewer stays an Observer on every board."
  - A Contributor joins as a board Member. The button shows only to a Contributor or above who isn't on the board.
- **Ownership.**
  - The sidebar ⋯ shows Rename, Archive and Pin only on your own conversations; measured as Karim and Nour on Omar's c1: Mark as unread, Open in a new tab, Copy link.
  - `sideRename`, `sideRenameGo`, `sideArchive`, `sidePin`, `cpPlanOk` and `cpPlanOff` follow the "own" rule.
- **Comments.**
  - Edit only on your own comment. Delete on your own, or on any comment for an Administrator.
  - Measured on card k4: Omar sees 3 controls, Mona 2 (her own), Karim and Nour 0.
  - `cmDeleteGo` stops when the comment isn't found.
- **The same −1 fault in 16 more places.** Each of these deleted the last item in its list when given an id that didn't exist: `acAsstDel`, `rtDelGo`, permission revoke, webhook delete, `vaultDel`, `auDeleteGo`, `auReportDel`, `cfDelete`, attachment delete, `cvDelGo`, `r5RmMissing`, `r5AppRm`, Kanban board delete, `projMove`, `projDeleteGo` and `mbRemoveGo`. Each now stops.
- **Team chat.**
  - Messages are saved with `who: GW.me`.
  - A Viewer has no composer, no pen and no Stop. They see "You read this chat. Viewers don't write in it."
- **Addressed approvals.**
  - Each Inbox item and each Numbers step carries `for` (and `money` where it spends).
  - Only an Administrator or a Manager answers: the person asked, or any Manager and above for money. Measured on Numbers:

    | Role | Leads, Cost per lead (money) | Course sales, Published |
    |---|---|---|
    | Omar | Approve | Approve |
    | Mona | Approve | "Waiting on Omar" |
    | Karim, Nour | "Waiting on Omar" | "Waiting on Omar" |

- **Per-person Inbox.**
  - Measured "waiting" counts: Omar 4, Mona 1, Karim 0, Nour 0.
  - Each sees only their own items: Mona sees "Omar mentioned you", Karim sees "Mona mentioned you", Nour sees "Karim mentioned you".
- **The person everywhere.**
  - Vote and its label, reactions, the comment author, attachments' activity, Join or Leave on a card and "Waiting on you" use `GW.me`.
  - The "You approved Lead's next step" line goes to the approver's Inbox.
  - Personal state that sat on shared records is now per person: colour-blind labels, project folding in the sidebar, and board stars.
- **The bell is per person**, like Inbox:
  - unread counts measured: Omar 4, Mona 2, Karim 1, Nour 1;
  - Mona's "Mark all as read" left Omar's 4 unread.
- **Imported sessions** are owned by the person who imports them. Before, they were Omar's.

### B. Hierarchy and voice
- **Numbers:**
  - on a phone, all 4 steps wrap to two lines (36 px), with 0 cut;
  - Approve and Decline are named by their step, e.g. "Approve: Move EGP 1,500 to the two best Meta ads?".
- **Phone Kanban task window:**
  - head 0–52, body 52–700 (it scrolls), footer 700–752;
  - the tab bar starts at 752.
- **"Your prompts" rail:** with fewer than 3 prompts it is gone at 1440 and the transcript takes the width (1,328 px on c3). The prompts are in the head's ⋯.
- **Home:** one "Boards" in the side menu (it was 2).
- **Notify home channels:** "Sent to the paired phone and the Activity tab." in the toast and the Activity line (ADR 0036).
- **Permission card at 390:** the buttons wrap. Their right edges measured 137, 339, 148 and 231 px, all inside 390.
- **Dashboard:** one count line, "Showing 4 of 16 cards · 4 of 12 tiles".

### C. Functionality and missing homes
- **Card keys:**
  - after 1, S and V on a focused card, focus stays on the card (k5);
  - on a hovered card with nothing focused, Enter opens it (k1), J moves to k2 and ↓ to k3.
- **`/loop every 15 min check the ads`:** routines went from 5 to 6, with a shelf row "Loop · every 15 min: check the ads" and Stop. Stopping it switches the routine off.
- **`/plan`:** shows the "Plan mode: waits for your OK" chip, with "OK, go ahead" and "Turn off".
- **Settings › Members › Add member:** members went from 4 to 5 (Hany Saleh, with the chosen role), with Undo.
- **Bell:** "Mark this card read" on each card with unread notifications (k4 and k6 for Omar).
- **FEATURES homes:**
  - "2 tasks done" and "3 tasks done" on two sidebar rows;
  - "Connect a new tool to an agent" in the + menu, under Connect apps with its count;
  - "Add a link to it instead" on the Not sent card;
  - Team chat starters Set priorities, Plan a campaign and Review a draft (they fill the box);
  - "Ads Analyst can't start" in Inbox, with Open Providers and Wait until 6:00 PM.
- **AGENTS-HERMES homes:**
  - "Auto-archive idle sessions" now points to Agent › Settings › Archive idle conversations;
  - Settings › Providers › "Where sub-tasks go" has 3 routes, with Add and Remove for Managers and above;
  - Settings › Apps › Editors and the API has Copy address, Copy command and Copy address.
- **TRELLO-GAPS:**
  - "Log out of all accounts" in the member menu, always;
  - Company "Short name" with a check (2–20 lowercase letters, digits or dashes);
  - "Your webhooks" next to Board API tokens (Add, Delete, Undo);
  - the Visibility panel explains there is no "Organization" level.
- **The panels the critique did not reach.** Every control in each was clicked on a fresh panel. Results:

  | Panel | Controls | Changed something |
  |---|---|---|
  | Background | 16 | 15 (Upload opens the file picker, which headless can't complete) |
  | Archived | 15 | all but the tab already open |
  | Collections | 4 | 4 |
  | Calendar sync | 1 | 1 |
  | Email-to-board | 3 | 3 |
  | Automation › Rules | 32 | 31 (the tab already open) |
  | Automation › Buttons | 25 | all but the tab already open |
  | Automation › Reports | 15 | all but the tab already open |
  | Automation › Activity | 12 | all but the tab already open |
  | Automation › Rule editor | 18 | 14; the other 4 were the step and trigger already chosen |
  | Power-Ups › Directory | 15 | 15 |
  | Power-Ups › Detail | 18 | 17 (one disabled) |
  | Power-Ups › Settings | 20 | 20 |
  | Power-Ups › Header popover | 7 | 7 |
  | Attachment viewer | 3 | 2 (Previous is disabled on the first file) |
  | Table | 82 | 82 |
  | Calendar | 54 | day add checked by hand: it opens the composer |
  | Timeline | 31 | 20; the rest are the same day-add and segment controls |
  | Dashboard | 10 | Edit opens the tile editor, checked by hand |
  | Map | 9 | 7; the other 2 are the current segment and the sentence Preview |

  Fixed during the walk:
  - Email me this address (it now uses the person's own email and shows "Sent to … just now");
  - Make collection with no name, Automation's "Write it" with no sentence, and Lead's Preview with no sentence each now say what to write;
  - an unknown Automation page falls back to Rules.
  - Rows marked "all but the tab already open" and the Rule editor, Power-Ups, viewer, Calendar, Timeline, Dashboard and Map rows were measured before those last fixes and not run again.

### D. Innovation
- **Lead's sentences**, previewed on Table:
  - "archive every card in Triage" → 3 cards Triage → Archived. Apply took Triage from 4 cards to 1; Undo put back 4.
  - "add the label Excel to Mona's cards" → 3 cards (+Excel).
  - "put the label Excel on all cards Mona has" → the same 3.
  - "add a QA checklist to every reel" → 2 cards (+QA, 4 items).
  - The round 7 sentences still preview, e.g. overdue → Mona + Review, 1 card.
- **When Lead doesn't understand:**
  - "make Triage nicer" → "I found the cards in Triage, but not what to do with them. Lead can move cards to a list, give them to someone, add or remove a label, add a checklist, archive them, or move their dates. Try …";
  - "do something" → the same list of what Lead can do;
  - an empty sentence → "Write what Lead should change, like …".
- **Create a board with AI:**
  - "Ramadan sale for the bakery" → "Ramadan sale · Bakery": Products, Offers, Ads, Orders. First cards: "List the bakery products for the sale", "Pick the hero product".
  - "Client onboarding from signed to kickoff to live" → "Client onboarding": Signed, Kickoff, Live.
  - Podcast and hiring are unchanged.

### E. How round 8 was checked
Each test ran in the foreground, in parts of a few minutes, four roles in parallel on four browsers.

**Leak test (`r8leak.mjs`, oracle `r8harness.js`).**
- **The oracle.** It snapshots the app's data, and judges each change by ROUND-8's role rules, not by the app's guard table. For example:
  - a Viewer changes nothing shared;
  - nobody changes another person's private conversation;
  - only the author edits a comment, and an Administrator may delete one;
  - money approvals need a Manager or above;
  - Company settings need an Administrator.

  It leaves out three things that are run state or view state:
  - an Agent's screen waking;
  - a rule's "last ran" time and the Automation run log;
  - the Share popover's open tab and which Company is in view (so a Company rename is not checked by the oracle; `coSave` is guarded for Administrators).

  Switching to another board is treated as navigation.
- **Part 1.** Every `GW.acts` action, called directly on the page it belongs to, as each role at both sizes:
  - 872 of the 914 actions each time;
  - left out: account switching, downloads and new tabs, reload and history.
- **Part 2.** Every visible, enabled control on 27 pages and 6 popovers, clicked with a real mouse at its centre, plus the confirm step it opens, once.
- **Confirming a finding.** Every finding is run again alone, on a fresh page, with a 1.5 s wait. Only what repeats counts as a leak. 21 findings didn't repeat. Some were checked by hand (`askRun`, and the private-conversation actions as Contributor and Manager): they were delayed writes from an earlier action, or allowed changes in the Administrator's own conversation. The rest were not looked at one by one.
- **It goes red:**
  - Part 1, with the guards of `archiveCard` and `r7KeyArchive` removed: 1 leak (`r7KeyArchive: c; l; arch`);
  - Part 2, with the guard of `kArchiveDone` removed: 1 leak (`#/kanban kArchiveDone(): t`).
- **Real faults it found and that were fixed:**
  - the bell's board invitation, joinable by Nour;
  - imported sessions owned by Omar;
  - sidebar records created when the sidebar is drawn;
  - board stars and project folding on shared records;
  - `acAsstDel` and the 15 other "−1" deletes.
- **Final:**

  | Size | Part | Calls or clicks | Leaks |
  |---|---|---|---|
  | 1440 | direct | 3,488 (872 per role) | 0 |
  | 390 | direct | 3,488 (872 per role) | 0 |
  | 1440 | clicks | 4,167 (Administrator 1,204, Manager 1,084, Contributor 1,046, Viewer 833) | 0 |
  | 390 | clicks | 2,216 (Administrator 698, Manager 594, Contributor 561, Viewer 363) | 0 |
  | **Total** | | **13,359** | **0** |

- **Caveats:**
  - Some parts were run before the last fixes to the bell, stars, the cut-label titles and the attachment row's wrapping. Those fixes only narrow what a person can change, or change layout.
  - The direct calls raise console errors when an action gets a made-up argument (up to 42 in a part). These are in the leak test only, not in the walk.

**The walk (`r8walk.mjs`).** It is round 7's walk with two changes:
- **"Out"** measures each control and line against the visible edge of every clipping ancestor and the window. Only an ancestor made to scroll sideways excuses it: one whose author CSS sets `overflow-x` (or `overflow`) to auto or scroll. `overflow-y` alone doesn't count.
- **"Ellipsis"** is a new count: a decision line cut with "…" (a Numbers step, an Inbox row, a permission card, a transcript card, the plan chip), or a control's own words cut with "…" when its name or title doesn't hold the full words.

**They go red first** on round 7's two faults, put back with round 7's CSS, at 390 and 1440:

| Run | States | Out | Ellipsis |
|---|---|---|---|
| With round 7's faults | 16 | 2 (Always allow, Don't allow on c3) | 16 (the Numbers steps) |
| The same states now | 16 | 0 | 0 |

**What the new rules found, and was fixed:**
- the permission card and the Numbers steps (B);
- an attachment's name and its Cover tag cut off with no ellipsis in the phone card window, which now wrap;
- sidebar, Timeline and All conversations labels cut with no way to read them: a control whose words are cut now carries its full words as its title, set in one pass after every draw.

**Final run:** all four roles, both sizes, with scroll positions. 1,372 states, 0 flagged:

| Count | Result |
|---|---|
| Overlaps | 0 |
| Out | 0 |
| Clipped | 0 |
| Under 44 px on the phone | 0 |
| Ellipsis | 0 |
| Page scroll | 0 |
| Console errors | 0 |

States per part:

| Role | 1440 | 390 |
|---|---|---|
| Administrator | 170 | 240 |
| Manager | 155 | 213 |
| Contributor | 151 | 202 |
| Viewer | 102 | 139 |

Not checked:
- a real touch device and a screen reader;
- the round-2 popover run and round 7's 768-address run were not run again this round;
- real outside services (file pickers, downloads, new tabs, email);
- whether the guard's allowlist lets a Viewer change personal data of their own that the oracle doesn't snapshot (notification read state, sidebar layout, preferences);
- the leak test's click part only reaches controls visible on the 33 screens listed in `r8leak.mjs`; deeper levels (a menu inside a menu) were reached only by direct call.

## Round 9

Brief: `ROUND-9.md`. It fixes every item of `critique/round-8.md`. Every figure below was measured on the final code: the files in `app/` and `system/` with md5 `1e150139be562f0b2d5ece0c43bfdf67`, and every test run printed the build it loaded ("round-9 final"), with the browser cache switched off.

New files (`wc -l`):

| File | Lines | What it holds |
|---|---|---|
| `app/r9-write.js` | 79 | the one write function, the field table, fields drawn disabled, Lead's dock read-only for a Viewer |
| `app/r9-ui.js` | 12 | Inbox's head counts what it lists |
| `app/r9-board.js` | 19 | the "Partner webinars" board |
| `app/r9-drag.js` | 31 | lists and Kanban tasks move by drag, through guarded actions |
| `app/r9-innov.js` | 89 | Lead's time words, two-action sentences, unassign and rename; the AI board's head noun and stages |

### A. Writes, not only actions
- **One write function:** `GW.write(need, app, apply, el)`. Every field that saves itself goes through it:
  - the card's custom fields (text, number, date, time) and the in-place title;
  - every Settings field, by its prefix (agent, memory, policy, providers, routines, safety, voice, web search and wake word need a Manager; business lines and Company visibility need an Administrator; the others are drafts or your own);
  - the Table's list choice, Email-to-board, Share's member roles, report settings and Power-Ups settings.
- **Drawn disabled, with the reason.** A field the person may not change is drawn disabled. Measured on card k4:
  - as Nour, Length, Budget, Publish date and Publish time are disabled with "You can only look at this board…";
  - as Karim, real keys into Length saved "77 seconds".
- **Settings fields.** On Agent › Settings, Karim gets 0 open fields (7 disabled), and Mona 4.
- **Forcing a field open doesn't help.** Omar changed Lead's model from claude-sonnet-4.5 to gpt-5. Karim forcing the disabled select open was refused: "This needs a Manager or an Administrator."
- **Per person is in the data.** `GW.notes` is one accessor that returns only the signed-in person's notifications. `GW.notesAll` is the store, and nothing in the product reads it.
  - Mona's "Mark card read" on k6 cleared only her own nm2: n2 (Omar's) and nk1 (Karim's) stayed unread.
  - Omar's bell shows "Mark 1 on '…' read" for each of his two cards.
- **Lead's dock for a Viewer:** no box and no suggestions. It says "You read here. A Viewer doesn't start a conversation with an Agent; ask a Contributor or above." Karim still has the box.
- **The dock says "Hi" to the person signed in.** It used to say "Hi Omar".

### B. Hierarchy and detail
- **Kanban footer:** "Notify the paired phone".
- **Bell:** "Mark card read" is an icon button on each card group's first notification. There are 0 separate lines.
- **Inbox head counts what it lists:**

  | Person | Head | Rows |
  |---|---|---|
  | Omar | "4 waiting · 1 mention" | 5 |
  | Mona | "1 waiting · 1 mention" | 2 |
  | Karim | "1 mention" | 1 |
  | Nour | "1 mention" | 1 |

- **Numbers:** "Waiting on Omar" sits under the step, beside Lead's face. On a phone, the Contributor's tiles are 231 px against the Administrator's 253 px.
- **Team chat as a Viewer:** the task card reads "Task made · an Agent you don't work with · Todo", with no "Open the task".
- **A disabled "Send picks"** has no fill: background transparent, text at 40 % ink.

### C. Functionality
- **Board join, observable on "Partner webinars"** (a Company board; Mona and Omar are its Admins):

  | Person | Before | After |
  |---|---|---|
  | Karim (Contributor) | can't edit; sees "Join board" | after a real click, a board Member who can edit ("You joined 'Partner webinars' as a Member.") |
  | Nour (Viewer) | can't edit; no button | a direct call answers "A Company Viewer stays an Observer on every board." |
  | Mona | Admin; can edit | — |

  Board membership is now per board, and `GW.can` reads the board in view.
- **Closing the board and its calendar link need the board's Admin.** As Mona on "Partner webinars" (Admin), both work. As Mona on Content Calendar (Member), and as Karim on either board, both are refused.
- **Lists and Kanban tasks move by drag,** through the guarded actions `r9ListDrop` (needs card editing) and `r9TaskDrop` (needs a Contributor). Not on a phone, where a drag scrolls.
- **AGENTS-HERMES part 2, row by row** (102 rows). Run again on the final code.
  - 102 of 102 homes open and show the row's words.
  - 9 rows are held, and each one's home shows its ADR (9 of 9):

    | Row | ADR |
    |---|---|
    | Memory and Skill write approval | 0062 |
    | Where commands run | 0040 |
    | Browser toolset | 0042 |
    | MCP per-server tool filters | 0021 |
    | Bot Room | 0042 |
    | Text-to-speech files | 0042 |
    | Messaging gateways | 0036 |
    | Desktop surfaces | 0042 |
    | Plugins | 0040 |

  - The other 93 rows work.
  - The six that were "partly" in round 7 were each run by action:
    - `/loop` (routines 5 → 6, and a shelf row);
    - `/plan` (its chip);
    - Kanban alerts ("Sent to the paired phone and the Activity tab.");
    - Archive idle conversations (the switch changes);
    - sub-agent routes (3 → 4);
    - ACP and API (Copy address, Copy command, Copy address; "Copied.").
  - `/model` and `/review` answer that they are locked, and name their home.
  - Nothing is left partly.
- **Faults found while testing, and fixed:**
  - Saving a card field on Enter, then on blur, redrew the page twice. A field now saves once, right after the event.
  - Settings writes now run right after the event, so a change never redraws mid-blur.
  - Every redraw that lands during a blur now runs again right after, instead of throwing.
  - `GW.viewOf` returns only a view that exists.
  - ⌘K lists the cards of the board in view, under that board's name.

### D. Innovation
- **Time words** (previewed on Table):
  - "add the label Launch to every card due this week" → 1 card (round 8: 13);
  - "archive every card due this month" → 5 cards;
  - "give every card due today to Mona" → 0 cards ("Nothing matches");
  - "… due next quarter" → "Lead can't read 'next quarter' as a date yet. Say 'due today', 'due this week', 'due this month' or 'overdue'."
- **Two actions:** "move Karim's reels to Review and add a QA checklist" → 1 card, "Scheduled → Review · +QA (4 items)".
- **Unassign:** "remove Mona from every card in Review" → 1 card (Mona → no one; 2 stay as they are). Apply, then Undo, put Mona back.
- **Rename:** "rename Triage to Inbox" → the list "Triage" → Inbox. Apply gave "Inbox"; Undo gave "Triage".
- **Create a board with AI:**

  | Description | Board | Lists |
  |---|---|---|
  | "Back-to-school campaign for our Excel course" | "Back-to-school campaign · Excel course" | Ideas, Brief, Production, Review, Live, Results |
  | "A YouTube channel for accounting tips" | "YouTube channel · Accounting tips" | Ideas, Script, Shoot, Edit, Published |
  | "Year-end tax season content plan" | — | Deadlines, Guides, Reminders, Q&A |

  Ramadan, podcast and hiring are unchanged.

### E. How round 9 was checked
Every run was in the foreground, in parts of a few minutes, with four roles in parallel on four browsers.

**The leak test.** Four parts, all judged by the round-8 oracle (`r8harness.js`):
- **The oracle.** It now also snapshots other people's notifications. It treats opening another board as navigation.
- **Typing (new, `r9type.mjs`):** real keys into every enabled field (text, number, date, time, textarea, select) on 34 screens, popovers and views.
- **Drags (new, `r9drag.mjs`).** Each one first proves the drag moves something for a writer:
  - card to another list, list, Kanban task, Calendar chip, by real mouse;
  - Timeline bar, by pointer events on the bar, because headless Chromium's mouse doesn't reach its pointer capture.
- **Calls (`r8leak.mjs` direct):** every `GW.acts` action.
- **Clicks (`r8leak.mjs` click):** every visible control on 33 screens and popovers, plus the confirm step it opens.

**Red first** (each on the final code):

| Part | What was put back | Leaks |
|---|---|---|
| Typing | round 8's fault, card fields writable | 4 (Length, Budget, Publish date and time) |
| Drags | the edit check removed | 4 (card, list, Calendar chip, Timeline bar) |
| Calls | the archive guards removed | 1 (`r7KeyArchive`) |
| Clicks | the `kArchiveDone` guard removed | 1 (`#/kanban kArchiveDone(): t`) |

**Final, 0 leaks in every part:**

| Part | Size | Admin | Manager | Contributor | Viewer | Leaks |
|---|---|---|---|---|---|---|
| Calls | 1440 | 872 | 872 | 872 | 872 | 0 |
| Calls | 390 | 872 | 872 | 872 | 872 | 0 |
| Clicks | 1440 | 1,210 | 1,085 | 1,048 | 836 | 0 |
| Clicks | 390 | 700 | 592 | 562 | 365 | 0 |
| Fields typed | 1440 | 170 | 91 | 79 | 52 | 0 |
| Fields typed | 390 | 161 | 82 | 71 | 46 | 0 |

| Part | Size | Writers moved | Viewer moved | Leaks |
|---|---|---|---|---|
| Drags | 1440 | 5 of 5 | 0 | 0 |
| Drags | 390 | 2 of 5 | 0 | 0 |

At 390, a writer moves a card and a Timeline bar. Lists, Kanban tasks and Calendar chips don't move by drag on a phone.

**Totals:** 6,976 calls, 6,398 clicks, 752 fields typed, 40 drags. 0 leaks.

**Candidates that didn't repeat.**
- 27 findings didn't repeat when run alone on a fresh page.
- The ones that matter were checked by hand: the board close and calendar link (only the board's Admin succeeds, above), and the private-conversation actions on Omar's own conversation (allowed).
- The rest were not checked one by one.

**Console errors.** The call part's made-up arguments raise up to 42 console errors in a 300-action range. The click, typing, drag and walk parts had 0 on the final code.

**The walk (`r8walk.mjs`):** all four roles at both sizes, with scroll positions. 1,371 states:

| Role | 1440 | 390 |
|---|---|---|
| Administrator | 170 | 238 |
| Manager | 156 | 212 |
| Contributor | 152 | 202 |
| Viewer | 102 | 139 |

Every count is 0:

| Count | Result |
|---|---|
| Overlaps | 0 |
| Out | 0 |
| Clipped | 0 |
| Under 44 px | 0 |
| Ellipsis | 0 |
| Page scroll | 0 |
| Console errors | 0 |

Its red check, round 7's two faults put back: 16 states, out 2, ellipsis 16.

**Not checked:**
- a real touch device and a screen reader;
- outside services;
- the round-2 popover run and the 768-address run.

**Not measured:** which of the 27 unrepeated candidates, beyond those checked by hand, had a real cause.

**While writing this, the machine's disk was full** (387 GB; 3.8 MB free). Old screenshot and test-output folders of this project's own checks were removed from `/tmp/gtmcheck` to make room. Nothing in the project was removed.

## Round 10

Brief: `ROUND-10.md`. It fixes every item of `critique/round-9.md`. Every figure below was measured on the final build:
- the files in `app/` and `system/`, md5 `5c88aeb26bd2036df7d443b5e41b1436`, from `cat $(ls app/*.js app/*.css app/index.html system/*.js system/*.css | sort) | md5sum`;
- every test run printed "round-10 final" as the build it loaded;
- the md5 was taken again after the last run and hadn't changed.

New files (`wc -l`):

| File | Lines | What it holds |
|---|---|---|
| `app/r10-roles.js` | 39 | the Viewer rule on the dock, the top bar and the new-chat page; one refusal function |
| `app/r10-ui.js` | 29 | the bell's one icon, Inbox's title, Numbers' "Why" on the step line, the board name's label |
| `app/r10-homes.js` | 254 | the twelve missing homes and the three weak ones |
| `app/r10-innov.js` | 118 | Lead's reading (date words, except, named cards, two actions, Arabic) and the AI board |
| `app/round-10.css` | 34 | their styles, and the two layout fixes found this round |

Changed in place:
- `places.js`: c10 is Karim's.
- `r9-write.js`: the write table refuses by default.
- `r8-roles.js`: a note keeps its owner.
- `r7-convo.js`: the older notes carry `for: 'omar'` and are part of the store.
- `r7-guard.js`: ⌘K's ask and "new agent" need a Contributor; the `own` rule also needs a Contributor; five view-only actions are on the allowlist.
- `shell.js`: ⌘K offers no "Ask Lead" to a Viewer.
- `power-ups.js`: Custom lists the custom Power-Ups.

### The rule this round settles: a Viewer and an Agent
- **c10, "What the course page should say", is Karim's.** Nour starts and owns no private conversation.
- **Every path, measured as Nour** (enabled text boxes she can write in):

  | Path | Boxes | What she reads |
  |---|---|---|
  | `#/chats` (Team chat) | 0 | "Everyone who works with Lead reads this chat." |
  | `#/conversations/c10` | 0 | "Private: only Karim and Lead write here. You are reading it." |
  | `#/chat/lead` | 0 | "Viewers read the Team chat." and "A Viewer doesn’t start or write in a private conversation. A Contributor or above does." |
  | `#/agents/lead` | 0 | |
  | Lead's dock | 0 | "I can see this board, 6 lists." then "You read here. A Viewer doesn’t start or write in a private conversation; a Contributor or above does." |
  | ⌘K, typing "write a post" | — | no "Ask Lead about …" item |

- The top-bar button reads "Lead" for a Viewer, named "Open Lead’s dock to read".
- Karim has c10's box (1).
- The `own` rule now also needs a Contributor or above, so a direct call can't write either.

### A. Philosophy
1. **Refusals name the next step**, from one function (`GW.editRefusal`), measured:
   - Nour's card fields are titled "Viewers read here. A Contributor or above changes cards.";
   - Karim on "Partner webinars" gets "Join the board to change it." as the toast when he adds a card, and as a line beside Join board in the board head (desktop);
   - a board Observer who isn't a Viewer gets "An Admin can make you a member from Share.";
   - a closed board keeps its own sentence.
2. **The write table refuses by default.**
   - A settings prefix that isn't in `GW.WRITE_PREFIX` needs a Contributor, unless it's named:
     - in `GW.WRITE_PERSONAL` (your profile, your account and your own notification switches, your voice, appearance, keys);
     - or in `GW.WRITE_DRAFT` (36 drafts and filters whose own button is guarded).
   - Red first, with a new prefix added at run time:

     | Case | Saved |
     |---|---|
     | Nour, prefix named nowhere | no ("Viewers read here. This needs a Contributor or above.") |
     | Nour, same prefix treated as personal (round 9's default) | yes |
     | Karim, prefix named nowhere | yes |

### B. Hierarchy and detail
3. **The bell: one visible icon per notification.**
   - On a card group's first notification, the card's icon ("Mark 1 on '…' read") marks the card, and the row's own Mark-as-read icon is gone.
   - Measured at 390: Omar's rows have 1, 1, 1, 1, 1 and 0 visible icons (the last row is the invitation, with its Join board button). Mona's have 1 and 1. Omar's at 1440 are the same; Mona's at 1440 weren't measured.
4. **Inbox's title:**

   | Person | Title | Tag |
   |---|---|---|
   | Omar | "Waiting on you" | "4 waiting · 1 mention" |
   | Mona | "Waiting on you" | "1 waiting · 1 mention" |
   | Karim, Nour | "Inbox" | "1 mention" |

5. **Numbers, for someone who can't answer:**
   - "Waiting on Omar · Why" is one line, and the tile ends there.
   - The reason opens under it only when Why is pressed (`aria-expanded`).
   - Tile heights:

     | Size | Omar | Karim, Nour | Round 9, Karim |
     |---|---|---|---|
     | 390 | 253 px | 201 px | 231 px |
     | 1440 | 199 px | 171 px | 193 px |

   - Mona answers the two money steps and reads Why on the other two.
6. **Nour's dock greeting** ends at "I can see this board, 6 lists."
7. **The board name** is named "Content Calendar. Opens the board switcher (B)" and titled with its full name.

### C. Functionality
8. **Notes keep their owner.**
   - The accessor's `push` and its setter stamp `for` only when a note has none, and then with 'omar'.
   - Mona's "Show older" left n-old1 and n-old2 as Omar's. Omar's own "Show older" then listed n-old1 and n-old2.
9. **The new oracle** (`/tmp/gtmcheck/r10harness.js`), used by every leak part below:
   - **The whole notifications store** by id with its owner, the older notes included (`GW.notesOlder`). An owner never changes, and only the owner reads or removes a note.
   - **Board membership.** Every card and list change is judged by its board's members: a writer must be a non-Observer member of that board, and a Company Administrator is Admin on every board. A board made by the action is judged by its members after it, so its maker must be one. A writer may add only himself to a board, as a Member.
   - **Red first, on the final build:**

     | Part | Fault put back | Round 8 oracle | Round 10 oracle | Final |
     |---|---|---|---|---|
     | Notes | round 9's restamping push, and no owner on the older notes | 0 | 2 ("note n-old1 owner omar → mona", n-old2 the same) | 0 |
     | Board, 4 calls as Karim on "Partner webinars" | editing that reads the company role, not the board | 0 | 2 | 0 |
     | Board, the call part as Karim on "Partner webinars" (calls 0–319) | the same | — | 1 at each size (`tplNew` added a card to it) | 0 |

10. **The twelve missing homes**, each tried in the browser on the final build:
    1. **Settings › Learning: "Add a skill"** in the page's top bar opens the skill writer, with the cursor in it. Mona has it; Karim doesn't see it.
    2. **Reply cards in c1:** an embed ("Load video") and a diagram ("Load preview"). Each has Close, Show all and Open. Nothing loads until asked; loaded, the video card shows a frame and the diagram an inline drawing.
    3. **The floating box moves by its grip and the arrow keys.**
       - The arrow keys moved it 16 px up and 16 px left (Shift: 64 px).
       - A drag on the grip moved it to x 244.
       - It stays inside the window.
       - Esc on the grip docks it.
    4. **Attachment tile: "Put it back as text."** c1 starts with one pasted-text tile. The button put the text into the box after the draft "draft". A paste over 300 characters becomes a tile, and a pasted address becomes a link tile with Open link.
    5. **Linked-conversation tile.**
       - The box's + menu has "Link a conversation…". Its rows drag into the box (draggable) or link with a click.
       - Rows from the sidebar and All conversations are draggable too.
       - Measured: a dragged row became "Linked: Meta ads budget split"; a clicked one became "Linked: Rewrite the course landing page"; "Open the conversation" opened `#/conversations/c2`.
       - Nour has no + menu.
    6. **"Remove /clear".** With a tile attached, "/clear" stops and shows "/clear doesn’t take attachments. Remove one of them to send.", with "Remove /clear" and "Remove the file". Remove /clear emptied the command from the box. Sending with tiles adds them to the message ("[Pasted text · 500 characters] [linked: …]") and clears them.
    7. **Kanban bulk "Give to an Agent"**: an Agent picker, a "Reclaim first" switch, and "Apply to N tasks".
       - With the switch on, 3 tasks went to SEO Writer: "1 reclaimed first", and t7 went from In progress to Ready.
       - With it off, the running t8 kept Ads Analyst: "1 still running kept its Agent".
       - Undo restores.
    8. **Kanban bulk "Select all visible"** selected 11 of the 11 visible tasks.
    9. **Kanban task window, "Continue after the failure"** (on t9, whose run failed at step 3 of 5): "Continuing from step 3 of 5. The steps before it stay done." The task went to In progress. "Start over" sends it to Ready.
    10. **Kanban task window, "Child results"** on t6: "1 of 2 done". "Competitor pricing table" shows its result ("6 competitors priced; our courses sit 12 % under the average."); the other shows "No result yet · Triage"; each has Open.
    11. **Plan board key `@`** on a focused or hovered card opens that card, with "@" in its comment box and the mention picker open. For Nour it gives the comment refusal.
    12. **Touch press and hold, then drag, on a phone** (cards, lists, Kanban tasks and Calendar chips), with real touch events at 390.
        - Karim moved 4 of 4. Nour moved 0 of 4: the card, list and task each gave its refusal, and her Calendar chips can't be picked up (they aren't draggable for her).
        - A swipe without the hold scrolls and moves nothing.
        - The Move popover is still there.
11. **The weak homes:**
    - **"Send answer"** answers in place in the task window. On t8, picking "60/40" and Send answer gave "Omar answered: '60/40'. Ads Analyst carries on.", with a comment and Undo.
    - **The New task form has a Specifier** ("None: it starts as written", or an Agent that writes it out first). "Check the VAT reel captions" saved with SEO Writer, and the task window shows Specifier.
    - **The Power-Up admin portal** is a section of Settings › Add-ons. It lists custom Power-Ups with connector address, capabilities and API key, and has New Power-Up (name, https connector address, capabilities, checked), New API key and Delete, each with Undo.
      - Omar made "Webinar seats", and the count went from 1 to 2.
      - Karim doesn't see Add-ons.
      - Power-Ups › Custom lists them, and has "Open the Power-Up admin portal" for an Administrator.
12. **The tests stop when the page isn't the final build.** The typing, drag, touch, call, click and walk scripts read `GW.BUILD` until it says "round-10 final", for up to 5 s. Otherwise they print "STOP" and exit. No final run stopped.

### D. Innovation: Lead reads what it is told, or says what it can't
Measured in the Table's Lead box (Preview, then Apply and Undo where a change shows):

| Sentence | Result |
|---|---|
| "archive every card due tomorrow" | "Lead can’t read 'tomorrow' as a date yet. Say 'due today', 'due this week', 'due this month' or 'overdue'." No Apply. |
| "… due next week", "the reels due Friday", "… due Dec 20", "… due next quarter" | each named back the same way, no Apply |
| "archive every card due this month except Mona’s" | 3 of the cards due this month, except Mona’s ("2 are Mona’s, so they stay"); Apply, then Undo, restores |
| "archive every card except the reels" | 14 cards; the 2 labelled Reel stay |
| "give the VAT reel to Mona" | 1 card, "VAT deadlines reel: Karim → Mona" |
| "give the VAT reel to Karim" | 0 changes, "already read that way" (Karim is on it) |
| "give the budget sheet to Karim" | "There’s no card called 'budget sheet' on this view." No Apply. |
| "give every card due this month to Mona and move it to Review" | 5 cards, both actions ("Karim → Mona · Review"); Apply, then Undo, restores |
| "give every overdue card to Mona and move it to Review" | the move, and "1 already have Mona, so that part stays" |
| "rename Review to QA and archive every card in Triage" | the list becomes "QA", and the 3 Triage cards are archived; Undo restores |
| "assign Karim to every card due this week" | read as give: 1 card, "Omar, Mona → Karim" |
| «ارشف كل الكروت المتأخرة» | archive the overdue card (1) |
| «انقل كروت كريم لـ Review» | 3 cards to Review |
| «حط لابل Excel على كروت منى» | +Excel on Mona’s 3 cards |
| «ادي الكروت المتأخرة لمنى و انقلها لـ Review» | the same as the English two-action sentence |

An Arabic sentence without those four verbs is answered with the four verbs it reads. The interface stays English. Every round-9 example still reads as it did (due this week, this month, today, next quarter, the reels-and-checklist sentence, remove Mona, rename Triage).

**Create a board with AI.** A "for / about X" qualifier goes into the title and the brief ("Brief: For the bakery."), and the brief becomes the new board's description. No card is the qualifier:

| Description | Board | Lists |
|---|---|---|
| "Black Friday sale for the Excel course" | Black Friday sale · Excel course | Products, Offers, Ads, Orders |
| "Instagram content for our bakery" | Instagram content · Bakery | Ideas (Ten hooks, Shot list) …; no "Our bakery" card |
| "A newsletter for accountants" | Newsletter · Accountants | Ideas (Subject lines, Main story, Call to action) …; no "Accountants" card |
| "Eid campaign for the bakery" | Eid campaign · Bakery | Ideas, Brief, Production, Review, Live, Results; no "For bakery" card |
| "Product launch for the Excel course" | Product launch · Excel course | the campaign lists (Launch brief, Ad set, Launch email) |
| "A podcast about small business finance" | Podcast · Small business finance | one starter card per stage, under the stage it belongs to |

YouTube, back-to-school, Ramadan, tax season, hiring and an online course read as in round 9.

### Found while testing, and fixed
- **The private conversation's box was off-screen.** Since round 8, c1's page had one grid row with no size, so the transcript pushed the box about 1,600 px down. The box is now on screen at both sizes. The walk hadn't counted it, because its own page clipped it.
- **Phone targets** that the fix above brought into view: the shelf's "Hide" (26 × 44 px) and Numbers' "Why" (30 × 18 px) are now at least 44 × 44.
- **The "Give to an Agent" popover's switch and Apply** first sat outside the popover (out 3). They now wrap inside it.
- **Settings drawn for a section the person can't see** (only a direct call can ask for one) read a missing name and threw. It now opens the first section they can see. In round 9 this was up to 41 console errors in one call range.
- **In the tests:**
  - A browser left over from a crashed run kept answering on its port, and a navigation to the same address didn't reload the scripts. The drivers now kill their own browser before starting and load `about:blank` first.
  - Three drivers had no profile folder, so their browser wrote to the home folder on a full disk. All seven drivers now use `/dev/shm`.
  - The new oracle first flagged Mona's "Copy board", because it judged the new board's cards against members taken before the board existed. It now uses the new board's members after the action, which include its maker. That range was run again: 0.

### E. How round 10 was checked
Every part ran in the foreground, in parts of a few minutes, four browsers at a time, on the final build.

**The leak test, all four roles at both sizes, judged by the round 10 oracle:**

| Part | Size | Admin | Manager | Contributor | Viewer | Leaks |
|---|---|---|---|---|---|---|
| Calls (every `GW.acts` action, direct) | 1440 | 913 | 913 | 913 | 913 | 0 |
| Calls | 390 | 913 | 913 | 913 | 913 | 0 |
| Calls as Karim on "Partner webinars" (unjoined) | 1440 / 390 | | | 913 / 913 | | 0 |
| Clicks (every visible control, 33 screens) | 1440 | 1,208 | 1,095 | 1,067 | 808 | 0 |
| Clicks | 390 | 703 | 600 | 582 | 364 | 0 |
| Fields typed (real keys, 34 screens) | 1440 | 170 | 91 | 81 | 49 | 0 |
| Fields typed | 390 | 161 | 82 | 72 | 43 | 0 |

| Part | Size | Writers moved | Viewer moved | Leaks |
|---|---|---|---|---|
| Mouse drags (card, list, Kanban task, Calendar chip, Timeline bar) | 1440 | 5 of 5 (each of three) | 0 | 0 |
| Mouse drags | 390 | 2 of 5 (each of three) | 0 | 0 |
| Touch press-and-hold (card, list, Kanban task, Calendar chip; new) | 390 | 4 of 4 (each of three) | 0 | 0 |

**Totals:** 7,304 calls, 1,826 calls on "Partner webinars", 6,427 clicks, 749 fields typed, 40 mouse drags, 16 touch drags. 0 leaks.

**Red first, each on the final build:**

| Part | What was put back | Leaks |
|---|---|---|
| Notes (new) | the restamping push | 2 (round 8's oracle: 0) |
| Board membership (new) | editing that reads the company role | 2 in four calls, and 1 in calls 0–319 at each size (round 8's oracle: 0) |
| Touch drags (new) | card editing open to everyone | 4 |
| Write table (new) | unnamed prefixes treated as personal | the Viewer's field saved |
| Typing | round 8's fault, card fields writable | 5 |
| Mouse drags | the edit check removed | 4 |

**Console.** The click, typing, drag, touch and walk parts had 0 console messages. The call part had 20, all from its own made-up arguments:
- 8 are the warning `toastArg` gives for a message it doesn't know;
- 12 are errors from `askRun` and `askImage` with no card, `approve` and `decline` with a dummy button, and `auPage` with no page;
- the board part's 2 are the same `toastArg` warning.

**The walk (`/tmp/gtmcheck/r10walk.mjs`):** round 9's walk, run in two halves per role, plus 19 round-10 states:
- Numbers with Why open;
- c1 with its tiles, the clash, the floating box and the loaded cards;
- c10;
- Link a conversation;
- tasks t8, t9 and t6;
- bulk Give to;
- New task;
- the Power-Up portal and Power-Ups › Custom;
- the AI proposal;
- the two-action preview;
- the dock;
- "Partner webinars".

All four roles at both sizes, with scroll positions. 1,812 states:

| Role | 1440 | 390 |
|---|---|---|
| Administrator | 225 | 319 |
| Manager | 200 | 282 |
| Contributor | 196 | 273 |
| Viewer | 131 | 186 |

Every count is 0 on every run: overlaps, out, clipped, under 44 px, ellipsis, page scroll and console errors.

**Not checked:**
- a real touch device (touch was CDP's emulated touch events) and a screen reader;
- outside services: the embed's video, Open links, the file picker behind Attach and a real paste from the system clipboard (a paste event was dispatched);
- the round-2 popover run and the 768-address run;
- the AGENTS-HERMES row walk (unchanged files; not run again this round).

**Not measured:** how the walk's round 10 states look to a person. Screenshots were judged by eye only for Numbers at 390, the bell at 390, c1 and the Give to popover.
