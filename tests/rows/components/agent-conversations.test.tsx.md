file: `components/agent-conversations.test.tsx`
promise: The Agent's Activity Conversations section lists the reader's chat with its context gauge and own options (#4042): the gauge reads the session's usage and context count, the options open on press, and a change posts to `/api/conversation-options` for that Conversation alone.
promise, a long list reads the gauges on the screen alone, one at a time, each row as it is scrolled to, and the models only of the options opened (#4270).
runtime: 1 s
also guarded by: conversation-chat-options.spec.ts (the same section in the app, with the roles and Plan first)
decision: new (#4042)
decision, extended (#4270)
