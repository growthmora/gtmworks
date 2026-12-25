file: `plan-board-card-beside.spec.ts`
promise: Beside a Plan card open at the side the board answers as it does alone (#5170, design-reference-layout's side peek), in the Work page's Plan tab at 1440x900:
promise, one press on another card opens it where the open one stands, without sliding in again, at its own address, Back going to the one before; a comment half written stays with its card; Tab goes round the card, and Escape closes it from the board too;
promise, a press on a control of the board closes the card and does what the control says (+ Add a card, a front's edit button), and a press on the bare board or on the card's own front closes it;
promise, dragging the board's background and the wheel move the board and leave the card open, a list under the card scrolls out to beside it, and Open full and a phone keep the board out of reach;
promise, in the Table, Calendar, Timeline and Map a press on another card's name, bar or pin opens it beside, and a Table cell opens its popover over the Table.
runtime: 25 s
also guarded by: plan-board-card-look.spec.ts (the board's head beside the card, #3810)
also guarded by, plan-board-board.spec.ts (the board out of reach under Open full, the keyboard in the card)
decision: new (#5170)

## Cases
| `plan-board-card-beside.spec.ts` "one press opens another card where the open one stands, and a draft stays with its card" | stays | New (#5170): which element a press reaches beside a fixed window, where the focus lands and the address after Back are the browser's. |
| `plan-board-card-beside.spec.ts` "a control of the board closes the card and does what it says, and the bare board or the card's own front closes it" | stays | New (#5170): the same press goes on to the control after the card closed, which only the browser's own click does. |
| `plan-board-card-beside.spec.ts` "the board moves beside the card, a list under it comes out, and Open full and a phone keep the board out of reach" | stays | New (#5170): a drag, the wheel and where a list stands beside the card are measured in the browser. |
| `plan-board-card-beside.spec.ts` "in the Table, Calendar, Timeline and Map a press on another card opens it beside, and a Table cell opens its popover" | stays | New (#5170): each view opens its card by its own press, a Timeline bar before the click. |
