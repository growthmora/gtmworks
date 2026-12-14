file: `components/waiting-boards.test.tsx`
promise: What waits on the reader is the Company's, not the board this browser chose (#3338): the sidebar's count, Waiting on you, Home's "Waiting on you" and Numbers read every board of the Company's Engine in the browser, each Card naming its board and opening on it, whichever board is chosen; one Card answered leaves the other counted and listed, never "Nothing waiting on you".
runtime: 0.3 s
also guarded by: kanban-waiting.spec.ts (the whole app over the fake Engine)
also guarded by, numbers-board.spec.ts (Numbers' two panels)
decision: new (#3338)
