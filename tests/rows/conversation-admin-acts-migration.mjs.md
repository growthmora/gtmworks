file: `conversation-admin-acts-migration.mjs`
promise: Replays both steps of the Administrator Conversation acts migrations (#3903): the owner or a Company Administrator writes and acts in a Conversation, Manager/Contributor/Viewer non-owners are refused, the owner's own pin and read marks stay own-only, conversation_writers records who wrote each person's message without keeping its words, and a branch belongs to the brancher.
runtime: —
also guarded by: conversation-admin-acts-migration.verify.sql (the schema and function clauses), conversation-admin-read-migration.mjs (reads stay as #3902 left them)
decision: new (#3903)
