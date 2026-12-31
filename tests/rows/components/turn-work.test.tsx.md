file: `components/turn-work.test.tsx`
promise: What an Agent did in a Turn is one line over its reply (#5660): closed once the Turn ended, it says what was done by kind and what failed, or how long the Agent thought; while the Agent works it says what it does now, told to a screen reader once, and becomes the summary in the same place, the words under it not moved.
promise: It opens to one card, a row for each thought and call in the order they happened, "Failed" the only state said; a long thought is one line until pressed, and a failed call opens to its error (#5523, #5660).
promise: While a provider, the summary of the earlier conversation or the person holds the Turn, the line under the transcript alone says so (#5660).
promise: While the Agent works the card is open with no press and shows its newest rows, eight at most, no taller for eighty calls more, through words between two calls and a wait on the person; it folds as the Turn ends, whole, on the same elements (#5124, #5523, #5811).
promise: A card the person closed stays closed as calls come, and one they opened, or opened a row of, stays open once the reply lands (#5811).
promise: On a phone the line and its rows are 44px to press and one line each, in both directions (#5660).
runtime: 3 s
also guarded by: conversation-work.test.mjs (the words and the rows)
also guarded by; turn-order.test.mjs (the order read from the Engine's rows)
also guarded by; team-chat.spec.ts, conversation-socket.spec.ts (live, after a reload and stored, in a real page)
decision: new (#5523)
decision, rewritten (#5660)
decision, extended (#5811)
