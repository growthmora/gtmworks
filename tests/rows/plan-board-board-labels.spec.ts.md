file: `plan-board-board-labels.spec.ts`
promise: Labels in a Plan board's menu (#1646)
promise, through gtmworks's gate, in English and in Arabic right to left: a Member opens Labels from the board menu (the drawer at the board's end side) and reads the board's labels with their colours, searches them, makes one from what was searched with a name and a colour, names and recolours another, leaves one being edited with Escape or the drawer's Back (back on its edit button)
promise, is told when the label being edited was deleted meanwhile by someone else, whether the page heard of it or only the store answered so (nothing saved)
promise, finds a label by its name with its spaces folded as the store keeps it, and deletes two; the label changed and then deleted reaches a card open in the Admin's browser at once; an Observer with Labels open reads them with nothing to change them with and sees each change as it is made; each change is an activity entry by whoever made it.
runtime: 15 s
also guarded by: plan-board-board.spec.ts (a board's labels at the HTTP interface and from the open card)
decision: new (#1646)

## Cases
| `plan-board-board-labels.spec.ts` "a Member makes, edits and deletes the board's labels from the board menu, and the change reaches a card open elsewhere (#1646)" | stays | The drawer, its forms, focus and Escape are the browser's, and the change reaches another person's open card through the live stream. Since #3700 one English, dark test (ADR 0070). |
| `plan-board-board-labels.spec.ts` "a Member makes, edits and deletes the board's labels from the board menu, and the change reaches a card open elsewhere, in Arabic (#1646)" | removed | #3700: one interface language, English, and one theme, dark (ADR 0070); `plan-board-board-labels.spec.ts` "a Member makes, edits and deletes the board's labels from the board menu, and the change reaches a card open elsewhere (#1646)" keeps the proof. |
