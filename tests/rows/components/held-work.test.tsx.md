file: `components/held-work.test.tsx`
promise: What a reader reads stays where it is on their screen as the rows of an Agent's work come in and fold over it (#5811), scrolled up or among the rows, at the end and near it, in a chat that scrolls or is shorter than its screen and on the page of a Routine's run; where the text grew too short to reach their place, room is held under it until they leave it or it fills.
runtime: 2 s
also guarded by: agent-work-seen.spec.ts (both chats in a real page)
decision: new (#5811)
