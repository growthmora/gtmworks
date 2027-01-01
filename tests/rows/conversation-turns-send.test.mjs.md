file: `conversation-turns-send.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, a message sent (split from conversation-turns.test.mjs, #1753): a message is a Turn whose Steps, words and end are the Conversation's events and whose record the Engine's session holds, with no Run; while the Engine makes a Conversation's session it is held as opening, then by the Engine's own id; a send is held as opening from before its row names a session, and the session it made as made while the send or its Turn is under way, and no longer once the Turn ended or the send made no Turn (#1921)
promise; a session a Run made is resumed, not made again; a message sent while a Turn runs is queued by the Engine and runs after it as its own Turn; one from the queue above the box (`idle`, #1500) is refused while a Turn runs or waits to begin, never queued by the Engine, and goes once it ended; a queued message's Turn, once it begins and is stopped, names the Engine's row of its message, even when its end comes in the same read as the history that names it (#1739)
promise; each Turn, a queued one's too, names the Engine's row of its message, so what each did is read from its own; two Conversations run at once on one socket; two tabs opening one Conversation at once share its session and its events; a message whose answer is lost is taken as started, never sent again, and its Turn keeps its name; one whose message the Engine never took ends failed with cause `lost`, the live read names it lost, and nothing is sent again (#1940)
promise; every event of a Turn and every line the live read relays for it carries the key of the send that started it, the key goes to no Engine message or prompt.submit (#2839), and is let go with the Turn's end (#2755).
promise; a Turn sent through an Outside assistant tells every reading page its assistant beside the person's unmarked words (#2135)
promise; an Engine that cannot be reached is answered unreachable and nothing is sent.
promise; the same words sent again while their Turn runs, which the Engine drops, end `lost` and take no later Turn's name, at once where the session says so, else once no Turn has run for the limit, all of them together, and before the next Turn is named though the session is read late; other words, and a message behind the gateway's own Turn, wait on; Try again while the message's Turn runs sends nothing and names that Turn (#5897)
runtime: 1 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
also guarded by, conversation-send.spec.ts
decision: new (#1473)
decision, split by concern (#1753)
decision, the assistant's live mark (#2135)
decision, extended (#2755)
