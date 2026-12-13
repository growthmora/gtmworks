file: `conversation-unsent.test.mjs`
promise: A first send refused before the Engine took it (no Engine, a session the Engine could not open, a message it did not take) lets the Conversation row its check wrote go, so the sidebar lists no empty Conversation;
promise, while a refused send in a Conversation that had its row, and a first send that went, keep theirs (#3028, was #2925).
runtime: 0.5 s
also guarded by: supabase/tests/unsent_conversation_dropped.sql (the check's `made` and the server's drop of only an untouched row)
decision: new (#3028)
