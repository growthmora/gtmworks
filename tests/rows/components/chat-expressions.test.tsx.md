file: `components/chat-expressions.test.tsx`
promise: An Agent's expressions in the chat a person has open (#700): the chat head's face and the sidebar's tile agree while the person types (listening, only from idle or asleep; an Agent that waits, works or is stuck stays so) and stop when the field is empty; sent, it thinks until the Run's first step and works after it, the reply being worked on shows from the moment it is sent with a 24px live face in the same state, thinking before the first step (#694)
promise, past replies are 20px and still, and done shows only when the Run ended well on the Conversation's live read (#876)
promise; a Run that ended failed or stopped, or paused for a question, never shows done; an empty chat's big face shows the sidebar's state and listens (a Card's sheet and its chat left with the old board, #846; a Channel's page left with Channels, #922).
runtime: —
also guarded by: agent-face.test.tsx (the face itself)
also guarded by, sidebar-live.test.tsx (the poll)
decision: new
