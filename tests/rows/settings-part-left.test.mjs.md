file: `settings-part-left.test.mjs`
promise: A Settings part's Engine read is its request's own (#3237, from #3235 and #1565): a browser that leaves the page closes the read's held Engine call, and nothing is kept for it; a call the read makes after the browser left is never sent and the read is not good; a read the browser stays for is answered and kept as before; and work other reads join (a test kept for the Company, the plugin's batch of read routes) goes on when the request that started it left.
runtime: 0.2 s
also guarded by: settings-part-kept.test.mjs (what a good read is and when it is kept)
decision: new (#3237)
decision, extended (#3216)
