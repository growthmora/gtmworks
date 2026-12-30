file: `conversation-turns-told.test.mjs`
promise: A private Conversation's Turn tells the person who wrote, once, how it ended, and each question or Permission request it stops at once (#5081); a Turn they stopped, one no person started and an answer given tell nothing; who asked goes with a retry, a steer and the Engine's own run after its restart.
runtime: 3 s
also guarded by: takeover.test.mjs (a Turn that changes hands between two web processes)
decision: new (#5081)
