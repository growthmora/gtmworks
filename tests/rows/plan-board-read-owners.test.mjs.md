file: `plan-board-read-owners.test.mjs`
promise: Each owner of a read on a board's page (the board, the open card's history, the Dashboard, the Inbox, the Planner, search, the bell) orders its reads with read-order.js, and an answer older than one drawn, landing after it, is never drawn over it; the Inbox's address renewed is not replaced by an older read, and is read again when a read drew first; a Plan my day that overtook a read reads the day again; a tile change of an opening since left leaves the next opening's change waiting; More pressed twice adds the next page once (#3082, CodeRabbit on #3135)
runtime: 0.3 s
also guarded by: `plan-board-read-order.test.mjs`; the disorder run (`.github/workflows/disorder.yml`)
decision: new (#3082)
