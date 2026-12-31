file: `plan-board-content-plain.spec.ts`
promise: A Plan board that never named a content reviewer is drawn as it was before platforms, reasons and comments (#5837, #5838, #5839)
promise: In the browser at 1440 and 390 px: the board's cards, its menus and a card's window have the outline kept in `tests/fixtures/plan-board-plain-board.json`, which was written on `main` before them.
runtime: 10 s
also guarded by: plan-board-content.spec.ts (a board with a reviewer)
decision: new (#5837, #5838, #5839)

## Cases
| `plan-board-content-plain.spec.ts` "at 1440 px a board that never named a content reviewer draws its cards, menus and card window as before (#5837, #5838, #5839)" | stays | The outline is what the browser draws from the page's own code. |
| `plan-board-content-plain.spec.ts` "at 390 px a board that never named a content reviewer draws its cards, menus and card window as before (#5837, #5838, #5839)" | stays | The same on a phone's layout. |
