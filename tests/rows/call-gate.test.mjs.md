file: `call-gate.test.mjs`
promise: One Settings read holds a few Engine calls open at most (#899): with a fake Engine holding each call and twenty Agents, the apps list, an app's own test, usage (one Company, and every managed Company sharing one limit)
promise, learning and Routines never hold more than `profileCallsAtOnce` of their own calls open; rows keep the Agents' order and an unanswered profile stays unknown; a page of all of them through a listener of `callLimit` loads within twice the least time it could before.
promise: The page is timed in held rounds under mock timers, never by the wall clock, so a loaded runner cannot fail it and a gate that sends its calls one wave too many still does (#3246).
promise: The Engine record is read once on the real clock inside one `enginePass`, and the page reads none while the clock is mocked, so a slow loopback read is never counted as held rounds (#3257).
runtime: 3 s
also guarded by: settings-part-queue.test.mjs (the browser's cap of four parts)
decision: new
decision, extended (#3246)
decision, extended (#3257)
