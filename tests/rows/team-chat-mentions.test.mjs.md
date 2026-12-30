file: `team-chat-mentions.test.mjs`
promise: Each Member a Team chat's message mentions is told once, when the message is in the chat, also when it is sent again, the database is away for minutes or another process takes over (#5084). A slow push holds up no other answer. The notification names who mentioned them and the Agent's Team chat, none of the words, and opens the chat at the message.
runtime: 2 s
also guarded by: supabase/tests/team_chat_mentions.sql (who may be told and what is read), team-chat-reactions.test.mjs (the send), team-chat-mentions.spec.ts
decision: new (#5084)
