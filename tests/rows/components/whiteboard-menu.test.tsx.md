file: `components/whiteboard-menu.test.tsx`
promise: The right-click menu of an open whiteboard (#5148, ADR 0053): for each kind of thing, for several at once and for a Viewer it holds the acts the bar shows, in its order; a panel opens beside the node; the keyboard opens it and Escape gives the focus back; the empty board's puts, pastes, chooses all, undoes and fits at the point pressed; the browser's stays on words being written, on selected text, with Shift held and on the bars; it stays in the window over the bars and closes when the board moves; and a right-click writes nothing.
runtime: 8 s
also guarded by: whiteboards-menu.spec.ts (the browser's own right-click, zoom, a finger and the database)
decision: new (#5148)
