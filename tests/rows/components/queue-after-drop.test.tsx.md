file: `components/queue-after-drop.test.tsx`
promise: A queued message whose hand-off got no answer is asked again after a wait, longer each time, under its key, with no Turn's end to wake it (`app/conversation/composer.tsx`, #4175)
promise: A browser off its network hands nothing over, and the message goes once, whole, when it is back (#4175)
promise: The closed panel says "Maybe sent" when nothing left in it goes on its own (`app/conversation/queue.tsx`, #4175)
runtime: 1 s
also guarded by: `conversation-queue.spec.ts` (the same drop against the running app)
decision: new (#4175)
