file: `conversation-turns-stop.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, Stop (split from conversation-turns.test.mjs, #1753): Stop ends the running Turn with the Engine's own stop, and the messages queued behind it, which the Engine lets go with it; a message sent while the stop is on its way runs as its own Turn; a Stop that names a Turn which has ended stops nothing, and the queued Turn begun since runs on to its reply.
promise: A Stop before any step leaves the Engine's boundary marked as the person's stop by gtmworks's plugin route, bound to the row of the message the Turn answered, and a read of the session waits for the mark; an Engine restart under a waiting Turn leaves the bare boundary, unmarked, read as a Turn that did not finish.
promise: (#3194)
promise: A mark that lands after the read stopped waiting for it holds back the live read's word that no Turn is open until it lands, so the page's next read draws the Turn stopped.
promise: (#3233)
promise: A stop's mark cut on its way to the Engine is asked for again, three times in all, so the Turn is drawn stopped; one that never gets through is logged (#5280).
runtime: 0.4 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
decision: new (#1473)
decision, split by concern (#1753)
decision, extended (#3194)
decision, extended (#3233)
decision, extended (#5280)
