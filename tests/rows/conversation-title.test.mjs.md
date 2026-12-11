file: `conversation-title.test.mjs`
promise: One rule names a Conversation in the sidebar, its own page's head and All conversations: the first line of its first message, else its first file, else its Agent (#155, #673; a morning's Conversation is no longer named by its day, #1030)
promise; the database's twin for All conversations is `public.conversation_title`.
promise; a sidebar row named by its Agent gives no session title, so it never takes a known title's place (#2839).
runtime: 0.1 s
also guarded by: supabase/tests/all_conversations.sql (the database's titles)
decision: new
decision, extended (#2839)
