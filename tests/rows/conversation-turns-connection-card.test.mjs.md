file: `conversation-turns-connection-card.test.mjs`
promise: The socket holder (lib/engine/turns.mjs) on the Hermes wire fake (#4561): the box that connects an App is a request its Turn waits on, closes by itself with the App connected, and closes on "Not now" for its own Turn and request alone; a connection card for anything else is answered with Continue at once (#1511), so no Turn waits ten minutes on a card nobody sees.
runtime: 1 s
also guarded by: app-box.spec.ts (the box in a browser), docs/engine-probes/app-box/probe.mjs (the card on the pinned Engine)
decision: new (#1511, #4561)
