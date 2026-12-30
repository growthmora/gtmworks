file: `plan-board-long-names.spec.ts`
promise: A name too long for a line, a link pasted as a card's name above all, stays inside its own row, column, chip and page on every Plan board screen that lists it, at a computer's width (1440 x 900) and a phone's (390 x 844).
promise: In the browser: on the board's Table view each card's name is drawn inside its own row; in Home's Up next it ends before the due date; on Your activity no line is wider than its place; on the Company's Table view the whole table fits at a computer's width, and at a phone's the Card column is no wider than the screen; on the open card at a phone's width a long label's chip ends on the screen, cut with an ellipsis, with the whole name in its title.
runtime: under 1 min
also guarded by, plan-board-views.spec.ts (a long label's chip on the Table view)
decision: new

## Cases
| `plan-board-long-names.spec.ts` "a card name too long for a line stays inside its row, its column and its page, and a long label inside its chip" | stays | New: where a name breaks, what a row grows to and what a chip cuts are the browser's layout. |
