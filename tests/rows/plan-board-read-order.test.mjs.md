file: `plan-board-read-order.test.mjs`
promise: The Plan board page's one read order (`addons/plan-board/public/page/read-order.js`, ADR 0064) draws a read's answer only when no newer one is drawn and no new question fenced it, and a write whose answer is the state is drawn as the newest, and can tell whether a read was asked while it was out (`asked`) (#3082)
runtime: 0.1 s
also guarded by: `plan-board-read-owners.test.mjs` (each owner using it)
decision: new (#3082)
