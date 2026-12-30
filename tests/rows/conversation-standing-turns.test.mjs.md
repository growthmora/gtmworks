file: `conversation-standing-turns.test.mjs`
promise: In a private Conversation, the `user` row the Engine writes to begin a Turn by itself (a goal's next, a loop's run, a background process's end) is one line of the Engine's, never the person's message, also when a Resume left it hidden, and the reply before it stays.
runtime: 0.4 s
also guarded by: none
decision: new (the private Conversation's side of #5069)
