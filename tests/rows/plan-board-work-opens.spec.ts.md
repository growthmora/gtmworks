file: `plan-board-work-opens.spec.ts`
promise: Work and the Plan tab open the board a person viewed last (#4547): the person's own, in the Company they are in, past boards closed, deleted, made a template or no longer theirs to read, and Home when none is left or the Add-on cannot say; one press, Home never drawn first, and Back goes to the page they came from.
promise: The board's name is one control that opens the switcher, by a press, Enter or B; "Rename board" is in the board menu for whoever may change the board; a long name is cut and pushes nothing out; a public board's visitor reads it as words.
promise: Create board opens one form over the board, from the switcher and the Create menu; Escape gives the focus back, a refusal is said inside it over what was typed, and the board made is opened.
promise: A Viewer is offered no Create button.
runtime: 60 s
also guarded by: plan-board-gate.test.mjs (what the server asks of the Add-on), components/plan-board-open.test.tsx (a press of a link asked where it goes), layout-walk.spec.ts (the head, the switcher and the form measured)
decision: new (#4547)

## Cases
| `plan-board-work-opens.spec.ts` "the board Work opens is the person's own, in the Company they are in, and passes over what they may not open (#4547)" | stays | New (#4547): The board is chosen by the Add-on's own query on the real database, as the person the gate admits, after real removals, closes, deletes and a template. |
| `plan-board-work-opens.spec.ts` "Work and the Plan tab open the last board with one press, never Home first, and Back leaves it, at 1440 (#4547)" | stays | New (#4547): The rail or tab bar, the router, the frame's own history and the pages the frame showed, which only a browser has. |
| `plan-board-work-opens.spec.ts` "the board's name opens the switcher from a press, the keyboard and B, and is renamed from the menu, at 1440 (#4547)" | stays | New (#4547): The control pressed and typed on as a person does, its focus, the name's cut and height measured, and a Viewer's and a visitor's own pages through the gate. |
| `plan-board-work-opens.spec.ts` "Create board opens its form over the board, says why a name is refused and opens the board made, at 1440 (#4547)" | stays | New (#4547): The form drawn by the server over a live board, its focus and refusals, and the board made through the gate on the real database. |
| `plan-board-work-opens.spec.ts` "Work and the Plan tab open the last board with one press, never Home first, and Back leaves it, at 390 (#4547)" | stays | New (#4547): The rail or tab bar, the router, the frame's own history and the pages the frame showed, which only a browser has. |
| `plan-board-work-opens.spec.ts` "the board's name opens the switcher from a press, the keyboard and B, and is renamed from the menu, at 390 (#4547)" | stays | New (#4547): The control pressed and typed on as a person does, its focus, the name's cut and height measured, and a Viewer's and a visitor's own pages through the gate. |
| `plan-board-work-opens.spec.ts` "Create board opens its form over the board, says why a name is refused and opens the board made, at 390 (#4547)" | stays | New (#4547): The form drawn by the server over a live board, its focus and refusals, and the board made through the gate on the real database. |
