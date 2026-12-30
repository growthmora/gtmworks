file: `plan-board-star-order.test.mjs`
promise: On the Plan board's page the person's star and watch of the board stay as pressed whichever lands first, their save or a read of the board asked before the press, and go back when the save is refused.
runtime: 0.5 s
also guarded by: plan-board-board-menu.spec.ts (both pressed in a browser, and under the disorder run's seeds); ordered-reads.test.mjs (no change of the board held is saved beside its writes)
decision: new (#4455)
