file: `components/queue-away.test.tsx`
promise: A message sent while the page was cut off goes once the install answers again, under its send key and in order, also when its chat is not open; an open chat hands on its own (#5796).
promise: One whose answer was lost is asked again as such, one refused for a running Turn is tried again, and one the server will not take waits for its chat to be opened (#5796).
promise: A message another tab queued while cut off is handed on by a page that never was, and an answer that comes once another person has signed in leaves their queue as it is (#5796).
runtime: —
also guarded by: device-app-offline.spec.ts (from another Conversation's page, to the Engine)
also guarded by: components/conversation-queue.test.tsx (the queue of an open chat)
decision: new (#5796)
