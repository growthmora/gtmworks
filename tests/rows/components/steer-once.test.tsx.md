file: `components/steer-once.test.tsx`
promise: A queued message steered into the running Turn stays kept, on its way, until the Agent took it; refused, it is back in the queue; with no answer it is "Maybe sent", never handed on as the next message (#4235).
runtime: 1 s
also guarded by: conversation-queue.spec.ts (Steer with this, through the app)
decision: new (#4235)
