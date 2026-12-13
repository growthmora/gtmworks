file: `settings-part-queue.test.mjs`
promise: One Settings page sends at most four Engine reads at once (#898): ten parts never have more than four open and every one is read, a read that fails frees its place for the next, and one no longer wanted before its turn is never sent.
promise, a queue made after another sends a read only while that one has none waiting, open or held (#3216): the reads behind a part already shown wait for the parts with nothing to show, a part about to ask holds the queue, and a read no longer wanted leaves it at once.
runtime: 0.1 s
also guarded by: settings-engine-wait.spec.ts (the cap in the running app)
decision: new
decision, extended (#3216)
