file: `components/turn-cards.test.tsx`
promise: A sub-agent's card as the page draws it (app/turn-cards.tsx withRelay, #1488): the live relay says how a sub-agent the session still has working is now; the session's own end (done, failed, with its seconds) is kept over a relay that still has it working; with no relay the card is the session's; in a batch the session says only "ended" of, each sub-agent shows the end the relay saw (failed, stopped or done)
promise, never a failed one as ended well, and stays ended while the relay still has it working; an older page's card whose result was not read takes the relay's state, working included.
runtime: 0.1 s
also guarded by: conversation-turn-cards.spec.ts (the card on a person's page)
also guarded by, conversation-turns-subagents.test.mjs (the relay's views)
decision: new (#1488)
