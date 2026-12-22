file: `components/agent-conversations.test.tsx`
promise: The Agent's Activity Conversations section lists the reader's chat with its context gauge and own options (#4042): the gauge reads the session's usage and context count, the options open on press, and a change posts to `/api/conversation-options` for that Conversation alone.
runtime: 1 s
also guarded by: conversation-chat-options.spec.ts (the same section in the app, with the roles and Plan first)
decision: new (#4042)
