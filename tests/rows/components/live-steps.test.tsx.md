file: `components/live-steps.test.tsx`
promise: While an Agent works (#646)
promise, in English and Arabic, from the view of the open Run the Conversation reads live (#876): the live line from the start, before any view (#756)
promise, with the working dot, the Agent's name and "Thinking…", then the tool and the Engine's preview, "Writing the reply…" between calls; each new step rises in (`is-swap`) but not the first; the reply being worked on shows before any step, with no list, and the steps that ended fill its steps list; when the reply lands the live turn and line go and the reply's list is the session's, drawn once, open if the live one was, and not rising again.
promise: A reader who opens mid-Run sees the step now and the steps so far at once.
promise: With no view read yet the line keeps "Thinking", never "is working on a reply" (#763)
promise, and the reply still lands; a Run whose events ended keeps the step it showed; on the page, a live read that fails, meets a network down or is cut before the Run's end says "No connection.
promise: Reconnecting…" with the alert icon in the warning colour and is read again (#1588)
promise, an offline event says it at once in Arabic, and an online event asks the read again at once, also one still waiting on the old connection, the warning staying until a read answers and draws the reply; the Run's end reads the Engine's session at once while the line holds until the reply is drawn, also when the page is drawn again with no open Run before that read lands (an Agent was made, #1077)
promise; a turn waiting behind another person's Run says "Working for" them.
promise: With reduced motion the step is text only.
promise: A channel's case left with the Channel page (#922).
promise: The live line reads Hermes's label of the call made now, and the raw line of a call it gave none (#1329).
promise: On a Turn on the socket the running call is drawn running at the end of the list; opened, it shows its arguments and that its answer comes, then fills in its output when it ends, with no read of the session (#1475).
promise: A beat on the live read draws nothing: the working line stays, no "No connection" comes, and the read is not asked again (#2512).
runtime: 4 s
also guarded by: live-run-steps.test.mjs (the stream and the fold)
also guarded by, conversation-steer.test.mjs (the Conversation's live read)
also guarded by, live-steps.spec.ts (the whole path)
decision: new (#646)
decision, extended (#2512)
