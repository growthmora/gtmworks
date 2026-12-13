file: `conversation-stopped-boundary.test.mjs`
promise: #3194: a Turn the Engine closed with its bare failed-turn boundary is drawn as a Turn that did not finish (lib/conversation-messages.ts pageMessages), whoever's Turn it was; one whose boundary gtmworks's plugin marked after its person's Stop is drawn stopped, the mark stored as an object or as JSON text.
promise: The newest page read just after a Stop (lib/conversation-messages.ts conversationMessagesPage, on the wire fake) waits for the mark on its way and draws the Turn stopped.
promise: (#3233)
runtime: 0.1 s
also guarded by: tests/stopped-turn.test.mjs (the rows told apart), tests/conversation-turns-stop.test.mjs (the mark asked for after a Stop on the wire fake)
decision: new (#3194)
decision, extended (#3233)
