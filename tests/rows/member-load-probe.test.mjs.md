file: `member-load-probe.test.mjs`
promise: The member-load probe's held end (`delayEndMs`) holds a read of the Conversation's messages from the press of Send on, before the Turn's first `began` line, until the end is let through, and never holds the live follow; a live body whose read fails after a Turn began lets the held reads go (#3239)
runtime: 0.4 s
also guarded by: member-load.spec.ts (the deliberate delayed-end check in the browser)
decision: new (#3239)
