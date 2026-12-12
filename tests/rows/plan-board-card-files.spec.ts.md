file: `plan-board-card-files.spec.ts`
promise: A Plan card's file is read, copied and written exactly as its card is (#1674).
promise: Through gtmworks's gate: the images a person's draft put on a card that its saved description does not name are discarded with their files, one it names, one a saved description once named and another person's staying; a card's image and attachment are read only by whoever opens the card, an archived card's or archived list's no more by a public board's visitor, whose board read names no archived card; a copied list or card copies only the files its cards still name, each written by the worker after the copy commits; an upload a board's Observer may not make is refused before the gate reads or stores any of it; a description or image saved from the board the editor opened on, once the card moved to another board, is refused (cardMoved) and nothing is written there.
promise: In the browser: an image chosen into a description left with Escape, or taken out of the text before the save, is no file of the card; a description saved after its card moved to another board says so and writes nothing.
runtime: 2.5 min
also guarded by: plan-board-board.spec.ts (a description's images through the gate and in the browser, #1373, #1719)
also guarded by, plan-board-attachments.spec.ts (attachments through the gate, #1375)
decision: new (#1674)

## Cases
| `plan-board-card-files.spec.ts` "through the gate, a card's files are read, copied and written as its card is (#1674)" | stays | Whether the gate stores an upload before the Add-on refuses it, and whether the worker deletes a discarded file, are the real gate's, storage's and worker's together. |
| `plan-board-card-files.spec.ts` "an image put in a description that is not saved goes with the draft, and a description saved after its card moved to another board is refused, the person told (#1674)" | stays | The editor's Escape and save, the image chosen in the browser's file chooser and the status line are the browser's own. |
