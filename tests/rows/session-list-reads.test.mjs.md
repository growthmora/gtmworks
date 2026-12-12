file: `session-list-reads.test.mjs`
promise: An Agent's list of sessions in the Engine is read again when it is 15 seconds old or is asked for a session the first time, and, for the session of a Conversation whose row was made in the last 10 minutes (never counted from when this server first asked for it) that the last read drew without its first words (not made yet, or made with no message yet) and the Engine did not answer missing, every 2 seconds, so a Conversation just started is listed by its first words with the sidebar's next poll, not by its Agent's name (#2731); no read begins while one is out.
runtime: 0.1 s
also guarded by: sidebar-doors.spec.ts (the recent chats list a private Conversation by its first words)
decision: new (#2731)
