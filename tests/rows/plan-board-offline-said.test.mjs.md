file: `plan-board-offline-said.test.mjs`
promise: A change made on a Plan board while the connection is down is said not saved, and stays said (#4194)
promise, the board's page in node with the test's own clock: the board read that fails after a write that was not saved, and each one after it, says nothing in its place; a read that fails alone says once that the board keeps trying; neither asks for a reload, and the board is back as it was saved once a read is answered.
runtime: 0.5 s
also guarded by: plan-board-lost-write.test.mjs (a write never answered counts as lost), plan-board-live.spec.ts (a board that catches up on what it missed)
decision: new (#4194)
