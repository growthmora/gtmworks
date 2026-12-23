file: `components/chats-lost-answers.test.tsx`
promise: A delete, an archive or a rename whose answer was lost says it may be done, never that nothing changed, and the page is read again only once the server can be reached (`app/refresh-reached.ts`, #4217)
promise: A Conversation already gone, by an earlier press or another tab, counts as deleted (#4217)
promise: A search of All conversations whose read fails offers Try again, and reads by itself as the network comes back (`app/c/[slug]/conversations/all-conversations.tsx`, #4217)
runtime: 3 s
also guarded by: all-conversations.spec.ts, conversation-delete.spec.ts and conversation-archive.spec.ts (the acts against the running app)
decision: new (#4217)
