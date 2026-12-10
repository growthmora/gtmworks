file: `plan-board-frame.test.mjs`
promise: The store's frame (#1771)
promise, with its database replaced: each watcher's `lost()` that throws after a lost commit, an `Error` and a thrown `null`, is logged as `broadcast` logs one, the transaction's turn is still marked done and the database's error is the one thrown, and a change committed on the board afterwards reaches its other watchers.
runtime: 0.1 s
also guarded by: plan-board-addon.test.mjs (a board's socket closes when a change may have been missed)
decision: new (#1771)
