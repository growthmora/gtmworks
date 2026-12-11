file: `team-chat-live-access.test.mjs`
promise: #2691: a Team chat's live stream asks again, while it stays open, whether its reader may still read it: a refusal ends the reader and closes what it read, a check that cannot answer keeps the reader, and none is asked before it is due.
promise: #2724: a refusal tells the stream before it ends the reader, so what the stream waits on is let go first, and a check is asked before each Turn after the first, which a beat between two Turns does not take, even a beat on which a periodic check was made.
runtime: 0.2 s
decision: new (#2691)
decision, extended (#2724)
