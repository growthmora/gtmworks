---
status: accepted
date: 2026-12-25
---

# Two pages stand beside each other, the second in a frame of its own

A chat and a board are worked on together, and until now one had to be left to see the other (#5172). Each page of gtmworks is made for
a window of its own: it reads the address, the window's width, the keyboard, and what the side panel's poll brings. This records how two
of them share one window.

## Decision

1. **The open page stays as it is, and the second is a frame of the same origin beside it**, as Lead's dock and the Plan board are. The
   window's own page is never drawn again as the other opens, changes sides or closes, so words being written and a board being saved
   are not touched. The page in the frame has a window's width of its own, so its layout, its menus and its keys need no second set.
2. **The open window decides everything.** One store (`app/beside-store.ts`) holds which page is beside, its side and which of the two is
   in use. A press on a link in either page asks it where the page opens: where it is on screen already, else in the place of its own
   kind when the two are a chat and a board, else in the side used last.
3. **The window's address is the open page's, and the page beside is in that entry of the browser's history** (`history.state`). The frame
   writes no entry of its own. So one step Back undoes one change of page in the side it was made in, a reload brings both back, and a
   copied link opens the one page it names. When the open page changes for one in another document, as between the Device app and a page
   of the server's ([ADR 0115](0115-the-screens-run-on-the-persons-device-as-one-app-over-the-api.md)), the page beside goes over with it (`handsOn`, `lib/quiet-moment.ts`, #5791).
4. **What is the window's is done once.** The rail, the top bar, the side panel with its poll, the tabs, the notices and the search box are
   drawn by the open window alone. The page in the frame is handed what the poll brought and follows only its own chat or board.
5. **A key belongs to the side in use.** The frame is another document, so a key pressed there reaches that page alone. The few that are
   the window's (the search box, Lead, the tabs, a new chat) are passed on by the frame.
6. **The browser keeps the share and the saved pairs**, by person and Company, as two addresses and a number. Nothing of it is in
   gtmworks's database or the Engine: it is about one screen.

## Considered options

- **Both pages in one document**, as two trees of the router. Rejected: every page would have to be told its width, its address and
  whether a key is its own, and every page made later too; the router has one address, and a second one would be ours to keep.
- **Both pages in frames.** Rejected: the open page would load again as the second one opened, and lose what was being written.
- **The pair in the address.** Rejected in the ticket: a link names one page, and the person it is sent to has a window of their own.

## Consequences

- The second page is a second load of the app in the same window: its memory is given back when the side closes, which the browser spec
  measures (`tests/beside-load.spec.ts`).
- A side that is closed is out of sight at once, but its frame stays until the writes it had under way are answered, so a board loses
  nothing it was saving. A frame inside it goes first: Chromium keeps the whole window in memory otherwise.
- The open page is not in a window of its own width, so its narrow layout is asked for by an attribute on its side
  (`app/shell/beside.css`). A page whose layout follows `@media` widths needs its rule there too.
- A page that is about the whole window (Inbox, Agents, Numbers, Settings) opens over both, and Back brings the two again.
