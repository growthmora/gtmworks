file: `pair-gateway.test.mjs`
promise: The install's own gateway image, given the very file the pair proof writes (`scripts/pair-routing.mjs` over `scripts/install-nginx.conf`), answers every page a candidate is given (#3651).
promise; a reload never cuts a request, since no connection is kept open for one to be sent on, through twenty reloads under load (#3651).
promise; a candidate killed half-way through a page is a failed request, never a cut page passed on as a whole 200 naming no build (#3651).
promise; a page a slow but working candidate takes long over stays its own, a read a frozen candidate holds goes on to A the moment it is killed, and a write it holds is never sent to A (#3651).
promise; a stopping candidate finishes the page it was rendering, from its own build, and its next visit goes to A at once (#3651).
promise; with the pages back on the owner and the candidate kept, an open page's own socket goes to the build it names and a board's to the owner, by the install's own rule, and a routing that leaves that socket on the owner is caught with its line kept (#5321).
runtime: 15 s
also guarded by: graceful-close.test.mjs, `./ci.sh install pair-handoff`
decision: new
