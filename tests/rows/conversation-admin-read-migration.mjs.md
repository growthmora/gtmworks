file: `conversation-admin-read-migration.mjs`
promise: Replays the Administrator Conversation read migration (#3902): an Administrator reads every Conversation of their Company and its child rows, a Manager, a Contributor and a Viewer not the owner read none of another's, and the page reads keep the own Conversations list to the reader without changing an owner's `read_at`.
runtime: —
also guarded by: conversation-admin-read-route.test.mjs (the server gate reads the same clause)
also guarded by; conversation-admin-read.spec.ts (the app over the migrated database)
decision: new (#3902)
