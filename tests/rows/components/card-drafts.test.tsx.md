file: `components/card-drafts.test.tsx`
promise: What a person types on a Card is kept in their own browser, as a Conversation's unsent message is (#1478): the comment, the answer to an Agent's question, a send-back reason, the title and the description come back after a reload, Back or Forward, with the text each box opened on kept so a save over a change made meanwhile is still refused as changed (#1743)
promise; a box that opens on a press opens by itself when its draft waited, an emptied description is a kept change of its own, an opened box with nothing changed keeps nothing, sending, saving or cancelling clears it, a send answered after its box was left keeps the newer words another visit wrote, and another Card and another person on the same browser show none of it (#1746).
runtime: 2 s
also guarded by: card-window.test.tsx (the comment field as drawn)
also guarded by, card-window-edit.test.tsx (a save refused as changed)
also guarded by, kanban-card-talk.spec.ts (the same on the whole app at 390)
decision: new (#1746)
