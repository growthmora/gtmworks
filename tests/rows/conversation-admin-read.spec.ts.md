file: `conversation-admin-read.spec.ts`
promise: The Administrator finds a Member's Conversation under People in All conversations, opens it, writes in it and stops the Turn, and the Member reloads and sees the Administrator's message under the Administrator's name and photo (#3902, #3903)
promise; the Member's unread mark and `read_at` stay as they were and the Conversation never counts in the Administrator's unread count
promise; a Member who left keeps their name on their Conversations, and People finds them under "Left the Company".
runtime: —
also guarded by: conversation-admin-read-route.test.mjs (the server reads and refusals)
also guarded by; conversation-admin-read-migration.mjs (the database's read policies)
decision: new (#3902), extended (#3903)

## Cases

| `conversation-admin-read.spec.ts` "an Administrator finds a Member's Conversation, writes in it and stops the Turn, and the Member reloads to see the writer's name and photo" | stays | #3903: the Administrator opens the Conversation with its composer and acts, writes there and stops the held Turn; the Member reloads and reads the Administrator's message under their name and photo, with the owner's marks and the Administrator's unread count unchanged; once the Member has left, People still finds their Conversation, under their name. |
