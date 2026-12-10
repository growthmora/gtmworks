file: `conversation-turns-connection-card.test.mjs`
promise: The socket holder (lib/engine/turns.mjs) on the Hermes wire fake (#1511): a connection card a Turn's tool opens (`connection.request`, as `manage_connections` opens on every socket session) is answered with Continue at once, so the Turn ends rather than waiting ten minutes for a card gtmworks does not draw, and no card is left open.
runtime: 1 s
also guarded by: plugin-connections-hook.test.mjs (the link put back in the tool's answer)
also guarded by, scripts/check-install-apps.mjs (the sign-in on the real Engine)
decision: new (#1511)
