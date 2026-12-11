file: `team-chat-live-access.test.mjs`
promise: #2691: a Team chat's live stream asks again, while it stays open, whether its reader may still read it: a refusal ends the reader (after telling the stream, so what it waits on is let go first) and closes what it read, a check that cannot answer keeps the reader, none is asked before it is due, and one is asked before each Turn after the first, which a beat between two Turns does not take.
runtime: 0.2 s
decision: new (#2691)
