file: `conversation-labels-route.test.mjs`
promise: A person reads and writes only their own labels and marks on Conversations, per Company, and an Administrator's labels on another person's Conversation are the Administrator's (#3908).
promise: A page drawn for another person, an outsider, a bad body and a database that cannot answer say so, and the refused writes never reach the database (#3908).
runtime: 0.3 s
also guarded by: supabase/tests/conversation_labels.sql (the same functions and tables as the database, with the cascades)
also guarded by, conversation-labels.spec.ts (the same through the whole app)
decision: new (#3908)
