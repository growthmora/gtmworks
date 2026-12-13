file: `plan-board-page.mjs`
promise: node helper: a Plan board page in Node (#3082): the Add-on's own server-rendered HTML parsed into a small DOM, its page modules imported in their order with no area started, and `fetch` answered by the test, one open read or write at a time and in any order
runtime: —
also guarded by: `plan-board-read-owners.test.mjs`, `plan-board-by-id.test.mjs`, `plan-board-settled.test.mjs`
decision: helper, new (#3082)
