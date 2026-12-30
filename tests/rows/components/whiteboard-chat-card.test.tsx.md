file: `components/whiteboard-chat-card.test.tsx`
promise: A whiteboard's card in a chat goes by the board's title, by its central topic when nobody has named it, and is Untitled whiteboard with neither (#5246).
runtime: 0.1 s
also guarded by: supabase/tests/whiteboard_agents.sql (the topic in the board's answer)
decision: new (#5246)
