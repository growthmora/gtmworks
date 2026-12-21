file: `components/sidebar-status.test.tsx`
promise: Group by status orders the Conversations panel by what needs the person, and Done is a named button reached by the keyboard and offered in the row's menu, archiving the Conversation (#3905).
runtime: —
also guarded by: conversation-inbox.spec.ts (the same through the whole app)
also guarded by, sidebar.test.mjs (the group order and its mix with Pinned and the filters)
decision: new (#3905)
