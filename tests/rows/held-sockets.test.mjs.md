file: `held-sockets.test.mjs`
promise: The sockets gtmworks carries behind a gate while their far side is still asked (#870, #1366): a browser socket waiting for its far side is closed within five seconds once the person's right is gone, and a far side that switches after that is closed, not kept; a browser that goes away while the far side is asked stops the ask, and nothing is joined
runtime: 2.1 s
also guarded by: plan-board.spec.ts
also guarded by, engine-dashboard-sockets.spec.ts (sockets already open)
decision: new (#1366)
