file: `conversation-turns-sign-in.test.mjs`
promise: The holder of a private Conversation's Turn and the watch of a Team chat, each on the Hermes wire fake (#5402, ADR 0098): the box for a sign-in or a one-time code is a request the Turn waits on, what is typed reaches the Engine once and is in no event, and "Not now", Hermes's limit, a Stop, a dropped socket and an Engine that starts again each end it, with nothing sent after.
runtime: 2 s
also guarded by: sign-in-box.spec.ts (the box in a browser), docs/engine-probes/vault/chats.mjs (the same on the pinned Engine)
decision: new (#5402)
