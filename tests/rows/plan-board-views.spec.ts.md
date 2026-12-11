file: `plan-board-views.spec.ts`
promise: A Plan board's views (#1387, spec #1365 stories 68 to 70)
promise, with the Add-on on each lane's database through its own role.
promise: At the Add-on's HTTP interface through gtmworks's gate: every board opens in the Board view; the view a person leaves a board in is kept for them alone, a Company Viewer's too, with no activity, the Board view kept by its name; a view the board has not got is refused, and a board the person does not read has no view of theirs; a card added with a due date is due then, in its one `card.created` entry, another person's read carries it, and a due date that is no instant is refused, writing nothing.
promise: In the browser, in English and in Arabic right to left: the switcher is Trello's Views popover, offering Board, Table and Calendar, then the Timeline and the Dashboard (#1388)
promise, with no lock or paid mark; the Table has a row per card with its list, labels, members, due date and Custom Field, sorts by card and due date up and down and back to the board's order, moves a row with the arrow keys and by dragging it (into another list too) as the board does, marks a card complete, opens it at its address and adds a card from its own Add row; the Calendar shows the month and the week, steps with Previous, Next and Today, shows a card on its due day and a checklist item on its own, moves a card a week on with Alt and an arrow and to another day by dragging it, at the same time of day, adds a card on a day in the list chosen due at noon, and shows two of a full day's entries and how many more; the board opens again in the view the person left it in; with the board's filter on, the Table's rows and the Calendar's entries are the cards it shows, a checklist item only with its card, and a row moved while it is on lands among the rows drawn (#1889).
runtime: 1 min
also guarded by: plan-board-board.spec.ts (dragging a card on the board)
also guarded by, plan-board-checklists.spec.ts (an item's due date)
also guarded by, plan-board-custom-fields.spec.ts (a field's value)
decision: new (#1387)

## Cases
| `plan-board-views.spec.ts` "through the gate, the view a person leaves a board in is theirs alone, and a card added on a day is due on it (#1387)" | stays | Who reads the board and whose view is kept are read through the gate's person and Role on the real database, and the due date is the real schema's. |
| `plan-board-views.spec.ts` "a Member switches a board to the Table and Calendar views, sorts, moves and completes rows, and moves and adds cards on days, in English (#1387)" | stays | The views are drawn by the browser from the board's read, with its time zone, pointer and keyboard, through the gate. |
| `plan-board-views.spec.ts` "a Member switches a board to the Table and Calendar views, sorts, moves and completes rows, and moves and adds cards on days, in Arabic (#1387)" | stays | As above, right to left: the week's first day and the days' order are the browser's own for Egyptian Arabic. |
