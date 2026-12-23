file: `plan-board-signed-out-said.test.mjs`
promise: Signed out while a comment on a Plan card is saved, the person goes on being asked to sign in: the board read that follows, answered as a visitor's (404), and each one after it, never says the connection is down in its place, and what was written stays in the box (#4452)
runtime: 0.5 s
also guarded by: plan-board-offline-said.test.mjs (a connection that is down)
also guarded by, plan-board-standing.spec.ts (a sign-out under an open board, through the gate)
decision: new (#4452)
