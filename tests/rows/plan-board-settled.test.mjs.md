file: `plan-board-settled.test.mjs`
promise: A Plan board region that reads holds `aria-busy="true"` while a read it owns is open and `"false"` once every one is done, failed or not; an element drawn anew carries the region's state, and one drawn over while the region read is told when it settles; a hold is let go once however often it is called (#2890, `addons/plan-board/public/page/settled.js`).
promise: The regions the server draws empty and reads at once (the board's canvas, the bell, Company views, the person's cards and activity) start busy in the page's HTML, and each page module that reads a region says it through settled.js.
promise: A read of the board holds the board, the open card and the Dashboard busy until its answer is drawn (#3074), and a write whose answer redraws them holds them from its send until that answer is drawn (#3068, #3082, `write` in board.js); a draw a held finger puts off holds the open card too until it is drawn.
runtime: 0.3 s
also guarded by: plan-board-drawer-planner.spec.ts, plan-board-notifications.spec.ts, plan-board-inbox.spec.ts, plan-board-home.spec.ts and plan-board-board-menu.spec.ts (the regions waited on in the browser)
decision: new (#2890)
decision, extended (#3082)
