file: `device-size.test.mjs`
promise: The Device app's first load measures the same when only the content hashes in its files' names differ, so a change to one screen never fails the budget of the first load, and code added to it still measures more (#5947).
runtime: 0.3 s
also guarded by: —
decision: keep
