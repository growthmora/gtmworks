file: `components/board-switcher.test.tsx`
promise: Making a board gives it a name, an icon, a description and a work folder and opens it when asked; a folder that is not on the server is said in place; the archive question says what becomes of the board and offers Export first; an import says the name the Engine gave and what it warned about; a board pinned is a tab, moved with the keyboard, and with none pinned nothing is drawn (#4908).
runtime: —
also guarded by: company-boards.test.mjs (the Engine's routes), kanban-boards.spec.ts (the whole app)
decision: new (#4908)
