file: `conversation-turns-long.test.mjs`
promise: A Conversation whose stored transcript is longer than one frame the socket takes still works (#5442): a message sent in it starts its Turn and is answered, a Turn running when the socket dropped is followed to its end, a file is put on a Team chat that long, and a process that takes over attaches to it beforehand.
promise: A frame dropped for its size writes one line with its length and the limit, and none of its text (#5442).
promise: Regenerate, Rerun and a rate limit's own retry start their Turn in a Conversation that long, the row of a message queued there is learned, and a branch of it is answered with its session, which holds the messages asked for and no more (#5444).
promise: A process that takes over is sent the rest of a running Turn to its end when its own socket dropped after it attached beforehand (#5444).
runtime: 5 s
also guarded by: conversation-turns-restart.test.mjs and conversation-turns-readers.test.mjs (the same resume in a Conversation of an ordinary length)
decision: new (#5442)
