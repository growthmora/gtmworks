file: `components/live-steps.test.tsx`
promise: While an Agent works (#646), from the view of the open Run the Conversation reads live (#876): the line in its reply says "Thinking" from the start, before any view (#756), then the call made now, and nothing else says it (#5660); the steps that ended fill its card, open with no press (#5811); when the reply lands the live turn goes and the card is the session's, drawn once, open or closed as the person left it, and not rising again.
promise: A reader who opens mid-Run sees the step now and the steps so far at once.
promise: With no view read yet the line keeps "Thinking", never "is working on a reply" (#763)
promise, and the reply still lands; a Run whose events ended keeps the line it showed; on the page, a live read that fails, meets a network down or is cut before the Run's end says "No connection.
promise: Reconnecting…" with the alert icon in the warning colour and is read again (#1588)
promise, an offline event says it at once in Arabic, and an online event asks the read again at once, also one still waiting on the old connection, the warning staying until a read answers and draws the reply; the Run's end reads the Engine's session at once while the line holds until the reply is drawn, also when the page is drawn again with no open Run before that read lands (an Agent was made, #1077)
promise; a turn waiting behind another person's Run says "Working for" them.
promise: With reduced motion the mark before the line is still (#5660).
promise: A channel's case left with the Channel page (#922).
promise: The live line reads Hermes's label of the call made now, and the page's words of a call it gave none (#1329, #5660).
promise: On a Turn on the socket the running call is drawn running at the end of the card; opened, it shows its arguments and that its answer comes, then fills in its output when it ends, with no read of the session (#1475).
promise: A beat on the live read draws nothing: the working line stays, no "No connection" comes, and the read is not asked again (#2512).
runtime: 4 s
also guarded by: live-run-steps.test.mjs (the stream and the fold)
also guarded by, conversation-steer.test.mjs (the Conversation's live read)
also guarded by, live-steps.spec.ts (the whole path)
decision: new (#646)
decision, extended (#2512)
