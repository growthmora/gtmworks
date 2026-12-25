---
status: accepted
date: 2026-12-10
---

# A right-click menu is a second door to the ⋯ menu, never a door of its own

Omar's decision (vault decision gtmworks/0167; spec #2531, first ticket #2532): in Trello and ClickUp a right-click on
a card or a chat opens the app's own menu, so the web app works like a desktop program. In gtmworks a right-click opened
the browser's menu (Back, Reload, Inspect), which never helps with gtmworks's things.

## Context

- [ADR 0041](0041-pressing-an-agent-opens-its-team-chat-and-gtmworks-watches-it-inside-the-engine.md) refused putting
  "New chat with this Agent" in a right-click menu, because such a menu is hidden and absent on a touch screen. That
  refusal stays right: an act that is only in a right-click menu is an act a person on a phone, or one who never
  right-clicks, cannot find.
- Every thing that has a right-click menu in this spec already has a ⋯ menu (a Conversation, a Project, a message, a
  Task, a card), which is on the screen, reached by touch and by keyboard.

## Decision

1. **A right-click menu holds exactly the items of the ⋯ menu of the same thing, for the same Role, and nothing else.**
   Every act on it is also on the ⋯ menu. A thing that needs a new act gets it on its ⋯ menu first, and the right-click
   menu has it because it is the same menu.
2. **It is one menu with two doors, drawn once.** The shared More menu (`app/more-menu.tsx`, `useMoreMenu`) opens from
   its row: the row hands it the area (a selector) that answers a right-click, a long press and the keys, and the menu
   opens at the pointer instead of under its button. No screen builds a menu of its own for right-click. A menu drawn on
   its own (the Project menu, with its colour swatches) opens through the same hook.
3. **The other ways in are part of the door.** A long press (about half a second without moving; a move or a scroll
   cancels it) on a touch screen, and Shift+F10 or the menu key on the row that has the focus, open the same menu; the
   keyboard's opens it at the part of the row that has the focus, with the focus on the first item, and a dialog the row holds (a reply's ⋯ sheet on a phone) is not the row's to answer. Arrows, Home, End, Escape and Tab behave as in the ⋯ menu;
   Escape and a press outside give the focus back to the row. Only one menu is open at a time: a second right-click
   moves it.
4. **The exceptions live in the one opener, and keep the browser's own menu:** on text that is selected, in a text field,
   with Shift held, on an empty spot, which no row answers, and on a link or an image inside a message's content (#2534).
   Point 5 covers rows that have their own address, but a link inside a reply has no ⋯ item for "Open in a new tab" or
   "Copy link address", so taking the browser's menu there would remove those actions. A row names these parts to the
   opener (`keep`); a sidebar row, which is itself a link, names none.
5. **A row that has its own address offers "Open in a new tab" and "Copy link" on its ⋯ menu,** so the right-click menu,
   which replaces the browser's on a link, loses nothing.
6. **A menu opened at the pointer is in the page's top layer** (the Popover API, #2534), so no ancestor's mask, clip or
   stacking hides it: a reply's menu opened low in the transcript was cut by the transcript's fading edge and lay under
   the box. Under its ⋯ button it stays in the page, as before.
7. **A message and a queued message answer too** (#2534): a reply that has a ⋯ menu answers a right-click anywhere on it
   (`.turn--agent`), and a queued message anywhere on its row (`.qrow`); a message with no ⋯ menu (a person's own) and
   the box keep the browser's. On a phone a long press on a reply opens its menu where the finger is, and so takes the
   place of the browser's own long press to select; Copy stays on the reply's row for the words.
8. **An act chosen from the right-click menu is the ⋯ item's own:** the same confirmation, the same Undo, the same Activity
   log line. The door changes nothing.
9. **While rows are selected, a selected row's menu holds the acts on the selection, and an unselected row's keeps its own
   ⋯ items** (#2533). The selection's acts are its bar's (Archive or Restore, over every Conversation chosen), so the
   door holds exactly what the bar holds; a row outside the selection leaves the selection as it is. The row has no ⋯
   button then, so its menu is a door only (`MoreMenu`'s `door`), opened by the same right-click, long press and key.
10. **On an open whiteboard the bars are the visible menu, and the empty board is a place that answers** (#5148). A thing's
   menu holds what the bar under the map shows for it, in the bar's order and groups, for one thing or for all that are
   chosen; an act that opens a panel opens the same panel beside the thing. The empty board is not the empty spot of point
   4: things are put on it, so its menu holds what can be put down at that point, Paste, Select all, Undo, Redo, Tidy up and
   Fit to screen, each of which has a button or a key of its own. Both menus are drawn from the lists the bars are drawn from
   (`canvas/actions.ts`): a new act is in both unless it says `barOnly`, which only an act of a bar over or beside the map
   can. Where nothing could be pressed (most things, for a Viewer) there is no menu and the browser's stays. The board works
   out itself what a spot is and hands it to the one opener (`useMoreMenu`'s `spot`). Moving or zooming the board closes the
   menu, and the finger that opened it drags nothing.

## Consequences

- A test of a screen proves the right-click item list equals the ⋯ item list for the same row and Role (a Viewer
  included), so the two doors cannot drift.
- A place where a long press already means something (the Plan board drags a card by it, and so does the Kanban board a
  Task, #2535) does not hand the menu a long press; its buttons stay the touch way to its menus. The opener takes this as
  `longPress: false`, and then the browser's own menu does not come over the drag either.
- A screen with one menu for many rows (the Kanban board's Tasks, whose menu is the Task window's acts, or the bulk bar's
  on a chosen Task) hands the opener the place and the row selector (`row`), and reads which row opened it (`of`); a spot
  on no row keeps the browser's menu.
