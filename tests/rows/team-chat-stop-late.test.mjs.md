file: `team-chat-stop-late.test.mjs`
promise: A Team chat's Stop is kept with the moment of its write when the Engine answered it, and with the moment it was sent when its connection dropped and its watch told of it later (#5828).
runtime: 0.5 s
also guarded by: conversation-turns-team-stop-mark.test.mjs (which moment the watch tells), supabase/tests/team_chat_stop_moment.sql (the row it writes)
decision: new (#5828)
