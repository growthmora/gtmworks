file: `offline-browser.ts`
promise: browser helper: Chromium runs behind a proxy nothing answers, which local names bypass, so every outside request fails in every context; the test fails naming the hosts, and a hook's fail the worker (new, #266).
promise: It also reads the app's client error reports and Chromium's page errors: a test fails naming one it did not declare, and a hook's fails the worker (#2343).
promise: Its client error list has no standing allowance: React's hydration error #418 was one until #2392 fixed its cause, and now fails a test like any other (#2392).
promise: It also reads each page a test used for an id two elements share: the test fails naming the id and the page's URL (#2554).
promise: A page the test closes itself is read just before its close, and a test that failed on its own keeps only its own error, with no second one for a duplicate (#2576).
runtime: —
also guarded by: offline.spec.ts
decision: helper
decision, kept
decision, extended (#2554)
decision, extended (#2392)
decision, extended (#2576)
