file: `conversation-turn-cards.spec.ts`
promise: In a private Conversation on the Engine's socket (#1488): a Turn that hands work to a sub-agent shows its card, whose Steps fill live with the newest three shown and the rest one press away, then Done with its result and time and what it did one press away, the Engine's own Turn answering the result read on to and its row never drawn as the person's, and the same card after a reload; a Turn that wrote two files ends with "2 files changed", folded until opened, naming each with New and its counts and opening it from the Agent's work folder, an edit is Edited and a file outside the Agent's folder is named alone and does not open, and a Turn that changed none has no card; where the Engine compacted messages with no words left one plain line says so and the rest reads as before, the Engine's summary carrier drawing nothing.
runtime: 20 s
also guarded by: turn-cards.test.mjs (the cards read from the rows)
also guarded by, conversation-turns-subagents.test.mjs (the relay)
decision: new (#1488)

## Cases

| `conversation-turn-cards.spec.ts` "a Turn that hands work to a sub-agent shows its card, which fills live as it works and shows the same after a reload" | stays | New (#1488): a journey across the live route's relay, the session read and a reload, on the socket gtmworks's web server holds. |
| `conversation-turn-cards.spec.ts` "a Turn that wrote two files ends with 2 files changed naming them, and each opens as the Agent's file does" | stays | New (#1488): the card from the session read and its files read through the Conversation's own file route, only the person's own. |
| `conversation-turn-cards.spec.ts` "where the Engine compacted messages it can no longer show, one plain line says so and the rest reads as before" | stays | New (#1488): the line drawn in the thread from the session read, the person's and the Agent's messages around it unchanged. |
