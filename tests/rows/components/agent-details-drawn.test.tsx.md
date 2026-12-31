file: `components/agent-details-drawn.test.tsx`
promise: Each tab of an Agent's details is drawn in the browser from plain data that went through JSON (#5784): its latest activity and its log from their entries, the files of the Conversation it is opened from, and its Library for a Manager and an Administrator alone.
runtime: 1 s
also guarded by: screen-conversation.test.mjs, screen-new-chat.test.mjs (the data, for each Role)
decision: new (#5784)
