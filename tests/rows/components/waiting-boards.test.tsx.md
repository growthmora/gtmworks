file: `components/waiting-boards.test.tsx`
promise: What waits on the reader is the Company's, not the board this browser chose (#3338): the sidebar's count, Waiting on you, Home's "Waiting on you" and Numbers read every board of the Company's Engine in the browser, each Card naming its board and opening on it, whichever board is chosen; one Card answered leaves the other counted and listed, never "Nothing waiting on you".
promise: Two boards' Cards with one id each open on their own board in the Agents' week, never the other's (#3338); a Company whose read never answered says it does not know in the menu, Waiting on you and Numbers, never that nothing waits; and what one account's read kept is dropped when another person signs in on the tab (CWE-524).
runtime: 0.3 s
also guarded by: kanban-waiting.spec.ts (the whole app over the fake Engine)
also guarded by, numbers-board.spec.ts (Numbers' two panels)
decision: new (#3338)
