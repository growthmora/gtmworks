file: `plan-board-move-all-count.test.mjs`
promise: Move all cards counts each card it moved as a change of the page's own on its way and a move of none as none (`addons/plan-board/public/page/list-menu.js`), so another person's change after it is drawn as it came, or the board read again while one of the page's own is still to come, with each answer landing in the order the test chooses and no read of the board resetting the count first (#1816, #3535)
runtime: 0.1 s
also guarded by: `plan-board-live.spec.ts` (the same three moves in a browser, where the test stack's disorder reads the board after each write)
decision: new (#3535)
