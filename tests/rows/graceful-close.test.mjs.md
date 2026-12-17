file: `graceful-close.test.mjs`
promise: gtmworks's web server told to stop takes no new connection, finishes the request it was answering, ends what is still open at its bound, and waits for the same drain on a second signal (`lib/graceful-close.mjs`, #3651).
runtime: 2.0 s
also guarded by: pair-gateway.test.mjs
decision: new
