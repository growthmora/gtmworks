file: `plugin-profile-reads.test.mjs`
promise: #2478: gtmworks's plugin answers many of the Engine's own read routes in one call.
promise: Over the plugin's own Python (with a stand-in for the dashboard's application): only the read routes it lists are answered, each with its own query forms (a path with another query, a route that writes or reveals, one of the plugin's own, or a profile name out of shape is refused)
promise, each path once and in order, at most eight at a time across every batch asked together, and a route that raises, runs out of time or is refused is its own 502, 504 or status while the others are answered.
promise: The one reveal a batch carries is the key and the address of a provider that lists its own models, the two names gtmworks reads them by, and no other variable (#2499).
promise: Over the Hermes wire fake through the driver: answers are kept for the read they were asked for, each read gets its own copy, a write drops them, outside a read nothing is asked, and an Engine without the route, a wrong key, one nothing answers, or a profile whose route fails leaves the read as it was.
promise: A revealed answer is kept for the read as an ordinary one, a variable a profile lacks is the Engine's own 404, and a reveal the Engine fails is asked again alone (#2499).
promise: An answer asked before a write, in this read or another, is not used by a read after it; a call a write overlapped keeps nothing; showing a key's value is no write.
runtime: 1 s
also guarded by: scripts/check-install-main-agent.mjs (each answer equals the route's own, on the pinned Engine)
decision: new
decision, extended (#2499)
