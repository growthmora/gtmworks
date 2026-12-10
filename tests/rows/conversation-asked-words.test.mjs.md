file: `conversation-asked-words.test.mjs`
promise: The words an Agent writes in the same message as its question, or beside a call that asked its person's permission, are read from the Engine's session above that card, in order, after the Turn (#1637, as #647 promised)
promise; words beside any other call stay out of the thread; "Copy full response" copies each part once; a stopped turn draws them once; a file a question names keeps the key of the message that wrote it, so the Files tab reads it (#1637, CodeRabbit).
runtime: 0.3 s
also guarded by: tests/conversation-socket.spec.ts (the live question card)
decision: new (#1637)
