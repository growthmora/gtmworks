# gtmworks · the chosen layout, round 1: one polished app

## What gtmworks is
gtmworks is a marketing operating system where AI Agents do the marketing and people direct them. A Company (a brand) has people (Administrator, Manager, Member) and Agents (Lead is the main one; others such as Copywriter, SEO). People talk to Agents in **Chats** (a Team chat everyone with that Agent reads, or a Private conversation), approve what Agents ask in **Inbox** (waiting on you), plan work on **Plan boards** (the people's boards: a complete Trello-class board) and watch the Agents' own work on **Kanban boards**. **Numbers** shows results. **Settings** holds the Company's and the person's settings.

## What is already decided (do not reopen)
- English only, dark only. No language or theme switch anywhere.
- Compact density like ClickUp on desktop (thin lines, small type, tight rows); comfortable on phone. Settings › Appearance offers Compact / Comfortable.
- gtmworks opens on Chats. No "Today" page.
- One **Work** page with two tabs: **Plan** (people's boards) and **Kanban** (Agents' boards). They stay separate boards.
- One top bar for the whole app. The Plan board has no top bar of its own: every item of its old top bar has a gtmworks home.
- The layout is **direction A v2** (`reference/A-v2.html`): a rail with labels, a context panel that folds away on Work so the board gets the full width, a card opening as a side peek. Plus **Lead's dock from direction B v2** (`reference/B-v2.html`): Lead opens beside any page (⌘J), knows what is on screen, floats over the page; the strip of Agent faces on the right edge.
- **Nothing is lost.** Every control in `FEATURES.md` (the whole app) and in `reference/trello-options/` (the Plan board's every option, popover, view and panel) keeps a home. Adding is fine.

## The Plan board: Trello's options, gtmworks's look
`reference/trello-options/` is an earlier, approved, exact copy of Trello. Use it as **the list of what the Plan board can do**: every option, setting, popover, view, panel and small behaviour in it must exist in your design. Do **not** copy its look, colours, layout or split into screens. Redesign all of it in gtmworks's own language, so the Plan board feels built into gtmworks, not an add-on, and improve it wherever you can (fewer clicks, clearer grouping, better defaults), without removing an option. Trello's small interaction details that make it pleasant stay: the quick card editor, dragging with a slight tilt, keyboard shortcuts, inline editing, the composer that stays open for the next card.

## Glitches found in A-v2 and B-v2: fix every one
1. A-v2: the card side peek covers the Work header (Create) and the board header (Filter, Share, Power-Ups, Automation, ⋯). The board's controls must stay reachable while a card is open, and the peek must offer "open full".
2. A-v2: the card's cover band is a flat bright fill, far too loud on dark.
3. A-v2: the card window's floating bar (Power-Ups · Automations · Comments) sits on top of the activity list's last items.
4. A-v2: three stacked bars before any content (top bar 40 + Work header 44 + board header 40 = 124 px). Merge the Work header (Plan/Kanban tabs, Create) and the board header into as few rows as the controls allow; content starts higher.
5. B-v2: the floating dock covers the board header's right-side controls. With the dock open, every page control stays reachable.
6. B-v2: the breadcrumb is truncated to "W / P. / Cont…": unreadable. Truncate the middle crumbs, never the current one, or drop the breadcrumb where the page header already says where you are.
7. B-v2: the board's name appears four times on one screen (breadcrumb, panel, Work header switcher, board title). One place reads it, one control switches it.
8. B-v2: the word "Work" is a heading twice (panel and page).
9. Phone: an Agent's task chip truncates its title beside "Open the task".
10. The rail's Inbox count badge overlaps the icon.
11. The board's last lists are cut at the right edge with no sign that it scrolls sideways.

## Colour and identity
- Chrome is grey, as `reference/design/DESIGN.md` says. **Orange means "waiting on you"** (Inbox counts, an approval waiting): keep it for that meaning only. Show selection and the current place with contrast (ink, a lighter surface, a thin ink bar), not orange.
- gtmworks has **no logo yet**. Write the name "gtmworks" in type; never draw a mark.
- An Agent's face is its orb in its own colour (`reference/design/` and the screens show them).
- Label colours on cards are the person's choice: keep the full label palette, tuned to sit well on dark.

## Craft bar: this round must look finished
- **Type and spacing**: one type scale (e.g. 11 / 12 / 13 / 14 / 16 / 20) and a 4 px spacing grid; rows 28–32 px on desktop, 40–44 px on phone. Align everything to it; no odd one-offs.
- **States** for every control: hover, focus-visible (a clear ring), pressed, selected, disabled, loading (skeletons, not spinners, for content), empty (a useful sentence and the one action), error (what happened and what to do).
- **Motion**: one motion system in `system/motion.css`: three durations (e.g. 120 ms for hover and press, 180 ms for popovers and menus, 260 ms for panels and the dock), one easing for entering (fast out) and one for leaving; animate only transform and opacity. Popovers grow from their anchor; panels and the dock slide in from their edge; the card peek slides from the right; tabs move their underline; cards move with FLIP when they reorder; a dragged card tilts slightly and lifts; counts tick. Everything honours `prefers-reduced-motion` (fades only). Nothing bounces, nothing blocks input.
- **Keyboard**: ⌘K opens search and jump-to; ⌘J opens Lead; the Plan board keeps its shortcuts (`FEATURES.md` lists them); Esc closes the top layer; focus returns where it came from.
- **Contrast**: body text 4.5:1 or more, secondary text 3:1 or more on its surface.
- **Real content**: the sample data in the reference prototypes (RS Learning, Mona Manager, Karim Member, Omar Administrator, the Content Calendar board, Arabic and English card titles). Content may be Arabic: give every content block `dir="auto"`; the interface stays English and left-to-right.

## What to build in this round
A single clickable app, `app/index.html`, that loads its shared parts from `system/` (`tokens.css`, `components.css`, `motion.css`, `shell.js`, `data.js`), so later rounds can add screens to it without restyling. Hash routes for each screen; a small screen strip at the bottom to jump between them; it works at 1440 × 900 and at 390 × 844.

Screens of this round:
1. **Chats**: a Team chat with Lead (messages, an Agent's task chip, the composer with attach, dictation, commands), the context panel listing conversations.
2. **Inbox**: waiting on you, with approve and decline.
3. **Work › Plan**: the Content Calendar board: the merged header (glitch 4), lists, card fronts with every badge kind, add a card, add a list, the quick card editor, a card being dragged, the filter popover, the board's ⋯ menu open at its first level.
4. **Plan card open**: the side peek and its "open full" state, with every section the card has (cover, labels, members, dates, description, checklist, attachments, custom fields, location, Ask Lead, comments and activity) and one popover open (Labels).
5. **Work › Kanban**: the Agents' board with its toolbar and a task open.
6. **Lead's dock** open over the Plan board (glitch 5), with the Agent strip.
7. **⌘K** search and jump-to, open.
8. **Phone**: Chats, Work › Plan (one list at a time), a card open, the drawer.
9. **Where everything went**: a table: every item of the old Plan board top bar and the old sidebar, and where it lives now.

The rest of the Plan board (every popover, every board menu panel, the five other views, Automation, Power-Ups, boards home, account pages) comes in the next rounds, built on the same `system/`. Keep that in mind: the board menu, the card window and the views need room for all of `reference/trello-options/`.

## Files in this project
- `reference/A-v2.html`, `reference/B-v2.html` and their `NOTES-*.md`: the chosen layout.
- `reference/screens/*.png`: gtmworks today.
- `reference/design/`: today's `DESIGN.md`, `globals.css`, the Plan board's tokens.
- `reference/trello-options/`: the Plan board's every option (open `index.html`; the pages need `shared/`).
- `FEATURES.md`: every control in gtmworks today, with where it lives.

When done, write `NOTES.md`: each glitch above and how it was fixed; the type scale, spacing and motion tokens; anything you could not place.
