file: `plan-board-copies.spec.ts`
promise: A Plan card copied alone, with its list, with its board or in a board made from a template keeps every part it had (#4187)
promise, through the gate and its database: one card with dates, a repeat, a reminder, a description, two members of whom one is an Agent, a label, a checklist item with its member and date, an attachment, a library photo as its cover, a sticker, a Custom Field and a location is copied each way and each copy compared with it, part by part, the people who are not on the copy's board and what a template leaves out (#1383) being the only differences; and a board that shows a mirror is copied with it.
runtime: 10 s
also guarded by: plan-board-board-menu.spec.ts (Copy board's own choices and refusals), plan-board-templates.spec.ts (a board from a template), plan-board-card-actions.spec.ts (what a person leaves out of a card's copy)
decision: new (#4187)

## Cases
| `plan-board-copies.spec.ts` "a card copied alone, with its list, with its board or from a template keeps every part it had (#4187)" | stays | New (#4187): each way of copying writes through the gate to the real database, and the copy is compared with its card part by part. |
| `plan-board-copies.spec.ts` "a board that shows a mirror of a card is copied, the mirror with it (#4187)" | stays | New (#4187): the database's own check on a mirror refused the whole copy, so the copy is made on the real database. |
