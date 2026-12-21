file: `conversation-admin-acts-route.test.mjs`
promise: #3903: every act on a Conversation is allowed to its owner and to a Company Administrator, and refused to a Manager, a Contributor and a Viewer who are not its owner, through the Conversation and command routes and the archive, rename and delete actions.
runtime: —
also guarded by: conversation-admin-acts-migration.mjs (the database clauses of each act)
decision: new (#3903)
