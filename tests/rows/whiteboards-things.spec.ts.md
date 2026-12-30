file: `whiteboards-things.spec.ts`
promise: What is placed anywhere on a whiteboard, by hand (#5052, ADR 0092): each kind by a click and by keyboard, an arrow, a frame and its contents, corners, a note dropped on a node, several at once, copies between boards, pasted lines and images, the board and one frame saved as a PNG, a Viewer, and a filled board at three widths with long Arabic and English.
runtime: 2 min
also guarded by: whiteboard-loose.test.mjs, whiteboard-images.test.mjs
decision: new (#5052)

## Cases

| `whiteboards-things.spec.ts` "each kind is put by a click where it should go, and by keyboard; an arrow joins two, and goes and comes back with them" | stays | Where a thing lands is measured on the screen, and each is there after a reload. |
| `whiteboards-things.spec.ts` "a frame moves what lies in it and leaves it when deleted; a note is resized, dropped on a node, and Tidy up moves nothing loose" | stays | Drags by a pointer, corners included, with the target marked before the drop. |
| `whiteboards-things.spec.ts` "several are chosen by a box, moved, aligned, spaced, copied to another board, duplicated, ordered and deleted as one" | stays | The browser's own clipboard, from one board to another. |
| `whiteboards-things.spec.ts` "several lines pasted are offered as a note for each, and an image pasted or dropped is placed and read back" | stays | The clipboard, a dropped file, the store and the image's own address. |
| `whiteboards-things.spec.ts` "the whole board, and one frame, are saved as a PNG that shows what the board shows, at twice the size" | stays | The file a browser downloads, measured and its colours read; one too large says so and offers its frames. |
| `whiteboards-things.spec.ts` "a filled board is read, moved, edited, added to and deleted from at ${width}" | stays | At 1440, 900 and 390, the last by touch alone. |
| `whiteboards-things.spec.ts` "a Viewer reads what is placed on a shared board and changes nothing" | stays | A Viewer's page, and what a screen reader is given of it frame by frame. |
| `whiteboards-things.spec.ts` "a board too large for one picture says so, and offers its frames" | stays | What one picture may measure is the browser's, and the frame offered is saved for real. |
| `whiteboards-things.spec.ts` "every kind one person puts, takes back and does again is seen by another who has the board open, without a reload" | stays | Two browsers, the socket and the database: each kind live, through undo and redo. |
