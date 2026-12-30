file: `plugin-session-reads.test.mjs`
promise: #3534: gtmworks's plugin reads a session's messages where its next Turn would be written (session_reads.py), over the plugin's own Python on a SQLite file with the Engine's sessions and messages columns: it walks the compression chain and the newest children as the Engine does, a tool's session passed over, but never into a child a sub-agent made, marked or not, holding rows or not, under the session, its continuation or two hops down, nor along the compression chain; it reads the landed session's page newest first with its compression ancestors, answers none for a session the store does not hold, refuses a malformed session, offset or limit, and refuses to read when the Engine's step is not the one it was written for.
promise: What a session ended with skips a reply that only says there is nothing to say, by the Engine's own rule, and drops a marker that closes a real one (#4679).
promise: A message a compaction wrote again keeps the delivery it came by and the kind it was first written with, by its own uid or the last its summary's row absorbed (#5505).
runtime: 0.1 s
also guarded by: docs/engine-probes/session-read.md (the same module on the pinned Engine's own store, SQL and route), tests/hermes-session-messages.test.mjs (the read as gtmworks makes it)
decision: new (#3534)
