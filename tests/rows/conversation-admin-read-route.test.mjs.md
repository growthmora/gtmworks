file: `conversation-admin-read-route.test.mjs`
promise: The Conversation read routes let an Administrator read another Member's and another Administrator's Conversation (#3902): the messages and usage reads pass for an owner or a Company Administrator, and a Manager, a Contributor and a Viewer who are not the owner get 404 `conversationNotFound` as for a Conversation that is not theirs.
runtime: 0.3 s
also guarded by: conversation-admin-read-migration.mjs (the database's read policies and own-list)
also guarded by; conversation-admin-read.spec.ts (the routes in the running app)
decision: new (#3902)
