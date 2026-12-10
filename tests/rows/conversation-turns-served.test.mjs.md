file: `conversation-turns-served.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, a Turn's work and what served it (#1485, split from conversation-turns.test.mjs, #1753): a Turn open is its Agent's work, waiting on its person while the Engine asks an approval, and none once it ends, and a finished Turn settles naming the provider and model that served it, one that ended while the socket was away past what the Engine plays back too, or whose socket dropped before the Engine said, named once the session is resumed, unless a later Turn ended while it came back, when neither takes the resumed model; a session attached again only for that model, whose playback fails, holds up no Turn open on the socket; an approval asked while the socket was away waits on its person once it is back; a turnSettled already aborted answers at once.
runtime: 6 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
decision: new (#1485)
decision, split by concern (#1753)
