file: `seed-restore.ts`
promise: browser helper: puts the lane's seed back before a file's first test in one transaction, and it is the one synchronous database call a spec's tree may hold (#2659)
runtime: —
also guarded by: blocking-calls.test.mjs
decision: helper
