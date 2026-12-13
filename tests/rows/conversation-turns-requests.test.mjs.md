file: `conversation-turns-requests.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, the Engine's requests (#1484, split from conversation-turns.test.mjs, #1753): a question of three parts is asked as one and answered with one part skipped; a Permission request allowed for the rest of the Conversation is not asked again in it and is in another; Always allow is kept on the profile so no Conversation of it asks again; a request raised while nobody reads is kept and answered by the reader who comes; one the socket missed while away is asked when it comes back; one nobody answers within the Engine's limit is settled as expired; and a choice whose answer is lost is settled with that choice once the Engine says it was taken (#1484 review).
promise: A request asked and withdrawn while the missed events are read is never shown.
promise: #3225: a question the socket missed while away is told as recovered (this process may not hold the Turn's earlier questions), and one asked live after it is not.
promise: Stop while a question waits closes it with the Turn.
promise: Stop while a Permission request waits closes it with the Turn, and its tool does not run.
promise: The page reads a Permission request a stop closed as closed, and one past the Engine's limit as not allowed.
runtime: 2 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
decision: new (#1484)
decision, split by concern (#1753)
decision, extended (#3225)
