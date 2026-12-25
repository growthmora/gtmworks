file: `whiteboards-menu.spec.ts`
promise: The right-click menu of a whiteboard in the browser with the database (#5148, ADR 0053): what the empty board's puts lands where it was opened at any zoom, a right-click held and moved drags nothing, a finger's long press opens it while a finger still drags, and a Viewer changes nothing.
runtime: 30 s
also guarded by: components/whiteboard-menu.test.tsx (what it holds for each kind of thing)
decision: new (#5148)

## Cases

| `whiteboards-menu.spec.ts` "what the empty board's menu puts lands where it was opened, nearer and further, and a copied note is pasted there" | stays | The browser's own right-click and clipboard, measured on the screen at two zooms, and read back from the database. |
| `whiteboards-menu.spec.ts` "a finger's long press opens the same menu and moves nothing, and a finger still drags" | stays | Real touch at 390, where the canvas library drags by the same finger. |
| `whiteboards-menu.spec.ts` "a Viewer of a shared board folds from the menu for themselves, and is given none where nothing can be done" | stays | A Viewer signed in, and the board unchanged in the database. |
