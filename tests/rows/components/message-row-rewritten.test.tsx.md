file: `components/message-row-rewritten.test.tsx`
promise: A page opened while a Turn runs draws the person's message once when the session holds it on another row than the live read names, during the Turn and after it, and the same words sent again as a second message (#4477).
runtime: 1 s
also guarded by: conversation-turns-rows.test.mjs (the uid the live read carries)
decision: new (#4477)
