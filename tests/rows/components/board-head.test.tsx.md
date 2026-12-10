file: `components/board-head.test.tsx`
promise: The board's head (#1780; design-reference-card: renderBoard's one .board-tools row): in English and Arabic, inside the shell's frame, the board has one `h1` a screen reader reads, with the board's name (the top bar's on a phone, its own sr-only one wider where the top bar is not drawn)
promise, no visible heading or subtitle, and no views switch (#2155).
promise: At 390×844 the board's tools are one row inside the window, New task shows only its plus with its name and tooltip, and the first Task starts within the top 200px; there Assignee, Business line, Archived and "Select several tasks" are one Filter menu that counts what is on, clears, and gives the keyboard back to its button after select mode; a Viewer's row is one row too.
promise: At 1440 the one row holds the board's filters and New task says its name.
runtime: 3 s
also guarded by: kanban-board.spec.ts
decision: new
decision; shortened (#2155)
