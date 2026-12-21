file: `conversation-admin-read.spec.ts`
promise: A Member writes in their Conversation while its live Turn is held, and an Administrator finds it under People in All conversations, opens it and reads it whole, live Turn included, with the composer and acts hidden (#3902)
promise; the Member's unread mark, `read_at` and pins stay as they were and the Conversation never counts in the Administrator's unread count.
runtime: —
also guarded by: conversation-admin-read-route.test.mjs (the server reads and refusals)
also guarded by; conversation-admin-read-migration.mjs (the database's read policies)
decision: new (#3902)

## Cases

| `conversation-admin-read.spec.ts` "an Administrator finds, opens and reads a Member's Conversation, live Turn included, leaving the Member's unread mark unchanged" | stays | New (#3902): only the running app joins an Administrator's All conversations People choice, another Member's Conversation opened with no composer or acts, the live Turn on the Engine's socket, and the owner's marks and the Administrator's unread count unchanged. |
