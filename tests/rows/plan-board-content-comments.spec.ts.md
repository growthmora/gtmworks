file: `plan-board-content-comments.spec.ts`
promise: The content reviewer comments on one exact part of a piece, by typing or by voice (#5839)
promise: Through gtmworks's gate on the real database: each comment is kept with the answer in one write and reads back letter for letter, on the card and in an Agent's tool, with what it is about; nobody but the reviewer saves one; beside the next version each says whether its words or its file are still there.
promise: In the browser at 1440 px by the keyboard alone and at 390 px by touch: words, a point and a second; a reload and a failed save keep every comment on the device; a point stands on the same place at both widths; no answer is saved while a comment is recorded or written down; a piece that changed saves nothing and leaves the comments to read and copy.
runtime: 1.5 min
also guarded by: plan-board-content-parts.test.mjs (every shape of a comment that is refused)
decision: new (#5839)

## Cases
| `plan-board-content-comments.spec.ts` "through the gate, each comment reads back letter for letter with what it is about, only the reviewer saves one, and one on what the version does not hold saves nothing (#5839)" | stays | The answer, its comments and what an Agent reads cross the gate and the real database in one write. |
| `plan-board-content-comments.spec.ts` "at 1440 px the keyboard alone comments on words, a point and a second; a reload and a failed save keep them, and a saved answer lets them go and shows them on the card (#5839)" | stays | Selecting by the keyboard, the device's store over a reload and a save that fails are the browser's. |
| `plan-board-content-comments.spec.ts` "at 390 px a finger comments on words beside the phone's own selection menu, on a point and on a second, and the point and the words stand where they stand at 1440 px (#5839)" | stays | A long press, the phone's own selection and where a point stands at two widths are the browser's. |
| `plan-board-content-comments.spec.ts` "a comment is spoken as the note is, no answer is saved while it is recorded or written down, and a piece changed meanwhile saves nothing and leaves the comments to read and copy (#5839)" | stays | The recording is the browser's microphone, and the piece changes in the real database under an open page. |
