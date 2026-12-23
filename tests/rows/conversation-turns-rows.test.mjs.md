file: `conversation-turns-rows.test.mjs`
promise: When the Engine writes a session's rows again in the middle of a Turn, the live read names the person's message by its own uid, the same words sent twice are two messages, and an edit or a rate limit's retry cuts the message on the row it is on now; where the plugin cannot tell the uid, the row is used as before (#4477).
runtime: 3 s
also guarded by: message-row-rewritten.test.tsx (the page draws it once)
decision: new (#4477)
