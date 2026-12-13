file: `member-load/in-page.mjs`
promise: helper of `member-load.spec.ts` (#3080): the timings taken in each Member's page (the first real row, the Agent details, the press, each marker's own row and reply, the live read's Turn start and end) and the delayed or missing event put in on purpose
promise, and the page ready to send (#3104)
promise, and the held end line holding the messages reads that would draw the reply before it (#3222)
promise, from the press of Send on, and a live read that fails letting the held reads go (#3239)
runtime: —
also guarded by: `member-load.spec.ts`
also guarded by, `member-load-probe.test.mjs` (#3239)
decision: helper
decision, new (#3080)
decision, extended (#3104)
decision, extended (#3222)
decision, extended (#3239)
