file: `components/conversation-writer-names.test.tsx`
promise: #3903: once more than one person has written in a Conversation, each person's message shows its writer's name and profile photo to the owner and every Administrator, as a Team chat names a writer; a Conversation one person wrote in looks unchanged.
runtime: —
also guarded by: conversation-admin-acts-migration.mjs (who wrote each message is kept by the database)
decision: new (#3903)
