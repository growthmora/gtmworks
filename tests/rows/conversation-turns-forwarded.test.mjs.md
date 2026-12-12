file: `conversation-turns-forwarded.test.mjs`
promise: The socket holder (lib/engine/turns.mjs) on the Hermes wire fake, a send while the Engine's gateway runs a Turn of its own in the Conversation's session (#2882, a Kanban wake): the forwarded send is answered queued and is the open Turn, but the live read draws no view of it until its own Turn begins, then draws it with its start, to its end.
promise; a Conversation the holder kept from before forwarded sends were marked (a dev server's reload) takes a forwarded send all the same, its Turn beginning and ending (#2882).
runtime: 0.5 s
also guarded by: kanban-conversation.spec.ts (the message waiting under the notice with its queued sign)
decision: new (#2882)
