file: `sidebar-acts.spec.ts`
promise: Undo after Done and after Snooze brings a row back to its group and place, its pin and unread mark included, and it is so after a reload (#4435).
promise: Resting on a row opens the whole of it in a card beside the panel, with no read of its own, and leaving, Escape and scrolling close it; by the keyboard it shows for the row in focus, whose description is the last words alone (#4435).
promise: Another person's Conversation has no Done (#4435).
promise: On a phone the row's button opens a sheet with the same facts and acts, 44 px each, and Back returns to the list (#4435).
runtime: 1 min
also guarded by: components/sidebar-acts.test.tsx (the 400 ms, lost answers, the focus after an act)
also guarded by; phone-overlay.spec.ts (the sheet among the shell's overlays)
decision: new (#4435)

## Cases

| `sidebar-acts.spec.ts` "Undo after Done brings a pinned, unread row back to its place in Pinned, and it is so after a reload" | stays | New (#4435): The middle one of three pinned rows, unread, archived and undone: its place, its marks on the screen, in the database and after a reload. |
| `sidebar-acts.spec.ts` "Undo after Snooze brings an unread row back to its place in Finished, also one an earlier snooze had brought back" | stays | New (#4435): Snoozed and undone twice, the second time standing where an earlier snooze's time had put it. |
| `sidebar-acts.spec.ts` "resting on a row opens the whole of it beside the panel, from the list's own read, and leaving, Escape and scrolling close it" | stays | New (#4435): The card's words, its place beside the panel, the focus left alone and no request for it, over the seeded Engine. |
| `sidebar-acts.spec.ts` "by the keyboard the card shows for the row in focus, and its last words are its description" | stays | New (#4435): Tab to the row; the row's name and its description say each word once. |
| `sidebar-acts.spec.ts` "another person's Conversation has no Done under Everyone" | stays | New (#4435): Neither the button nor the menu's item. |
| `sidebar-acts.spec.ts` "on a phone the row's button opens a sheet with the same facts and acts, 44 px each, and Done there can be undone" | stays | New (#4435): 390 x 844: the facts, every act's size, Back to the list with the focus on the button, Done and Undo, and Snooze's window over the list. |
