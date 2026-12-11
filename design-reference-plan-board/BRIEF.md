# gtmworks Plan board: Trello, exact copy (round 1)

## What this is
gtmworks's Plan board is the board where a Company's marketing team and its Agents plan content: lists, cards, labels, dates, checklists, comments. The owner's decision (2026-12-09): **the Plan board looks and behaves exactly like Trello first, in every small option; we improve it later.** This round draws that copy as a clickable prototype the owner will open, click through and judge tomorrow morning.

"Exactly like Trello" means: the same layout, the same sizes in pixels, the same spacing, radii, shadows, font sizes, weights and line heights, the same menus with the same items in the same order, the same popovers at the same widths, the same hover, focus, open and drag states. When you are unsure how Trello does something, look at the reference screenshot of that state; never invent a "nicer" version.

## Your sources (all in this project)
1. `reference/measure/MEASURE.md`: every visible Trello element measured from the live page today (box, padding, radius, colour, font size, weight, line height, shadow), screen by screen, plus Trello's design tokens (`--ds-*`). **These numbers are the spec. Use them, not your eye.** The raw data is in `reference/measure/NN-*.json`; the matching screenshot is `reference/measure/NN-*.png` (light theme, 1440 wide).
   - 01 board · 02 list menu · 03 filter · 04 board menu · 05 Create menu · 06 Share · 07 views switcher · 08 add-card composer · 09 quick card editor · 10 open card (card back) · 11 card "Add" menu · 12 labels · 13 dates · 14 checklist add · 15 members · 16 card actions · 17 cover · 18 attachment · 19 boards home.
2. `reference/rea/*.png`: 78 more screenshots of Trello taken on 2026-12-04, one per screen or popover (views, automation, Power-Ups, workspace, Inbox, Planner, board menu sub-panels, card copy/move/mirror, checklist item assign, shortcuts, ...). Use them for the layout of the screens `MEASURE.md` does not cover, with the sizes and tokens from `MEASURE.md`.
3. `reference/features.md`, `reference/flows.md`, `reference/data-model.md`: every Trello feature and flow, read from Trello. Every menu item listed there appears in the prototype.
4. `reference/measure/board-data.json`: the real board's lists and cards (the RS Marketing Pipeline board: Ideas, Brief & Copy, In Production, Review, Scheduled, Published). Use this content as the sample data, so the prototype looks like the team's own board. Card titles are Arabic; list names are English, as on the real board.
5. `gtmworks/DESIGN.md` and `gtmworks/plan-board-tokens.css`: gtmworks's own colours, only for the second palette (below).

## The only departures from Trello (on purpose)
- **Name and logo:** "gtmworks" in place of Trello's logo and name. Never draw Trello's or Atlassian's logo, and never write "Trello" anywhere in the interface.
- **Icons:** draw our own line icons at Trello's icon sizes and stroke weight (16 px and 24 px boxes), in the same places. Do not copy Atlassian's icon artwork.
- **Font:** Trello uses "Atlassian Sans". Use `fonts/InterVariable.woff2` for Latin and `fonts/IBM-Plex-Sans-Arabic-*.woff2` for Arabic, at Trello's measured sizes, weights and line heights. Load them with `@font-face` from `fonts/`; no font from a CDN.
- **Two palettes, one switch:** a small switch in the corner of every page toggles `data-palette="trello"` (default: Trello's measured colours, exactly) and `data-palette="gtmworks"` (the same screens with gtmworks's colours from `gtmworks/DESIGN.md`: neutral greys, the near-black primary, the agent and stage colours for labels). Only colours change between the two; sizes never change.
- **Two languages, one switch:** an EN / ع switch on every page. Arabic sets `dir="rtl"` and mirrors the whole layout (lists run right to left, the card back's comment pane moves to the left, popovers open mirrored), with every interface string in Egyptian Arabic as a team would say it («ضيف كارت», «اللستة», «الأرشيف», «المواعيد», «الـ checklist» stays as the team says it). English strings are Trello's own wording.
- **Light and dark:** Trello has both; draw light as the main look, and make the dark theme work through the same tokens (a third small switch). The same screens measured in Trello's dark theme are in `reference/measure-dark/` (same file names, with the 643 dark `--ds-*` tokens in each JSON's `tokens`): take the dark values from there.

## How to build
- One folder per part (`a/`, `b/`, `c/`, `d/`), one HTML page per screen, all sharing `shared/tokens.css` (both palettes, light and dark), `shared/base.css`, `shared/icons.js` and `shared/shell.js` (header, the three switches, the bottom Inbox/Planner/Board/Switch boards bar). The first part writes the shared files; later parts **add** to them and never change what an earlier part drew.
- `index.html` at the root: a plain list of every page, grouped by part, each with its English name. Each part adds its own pages to it.
- **Everything clickable is clickable.** Every button, menu item and card that opens something in Trello opens the same thing here: a popover, a sub-panel with a back arrow, the card back, a dialog. Escape and a click outside close a popover, as in Trello. A control whose target is drawn on another page links to that page. A text field accepts typing. Drag a card between lists and inside a list (a simple pointer drag with Trello's tilted "lifted" card and the grey drop placeholder is enough).
- Desktop 1440 × 900 is the main width. Trello's narrow layout (under 750 px: lists stay horizontal, the card back becomes full-screen) is drawn on the board and card-back pages only.
- Do not use helpers, subagents or background tasks: build every page yourself in this turn, in full, without stopping to ask for confirmation.

## Check before you finish
- Compare each page with its reference screenshot at 1440 wide: same positions and sizes within 2 px for the header (48 px), the board header, list width, card padding, popover widths.
- Every menu item in `reference/features.md` for that screen is present.
- Arabic: mirrored, no English interface word left except product names and the card titles that are English on the real board.
- List in your final message: the pages you wrote, any Trello state you could not draw, and any departure from Trello beyond the ones above.
