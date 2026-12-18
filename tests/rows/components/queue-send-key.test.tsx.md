file: `components/queue-send-key.test.tsx`
promise: A message whose send answer was lost, sent again from the box while a Turn runs, waits in the queue above the box under the key of its first send and is handed over under that key, so the server answers it with the Turn it already started (`app/conversation/composer.tsx`, `app/conversation/queue-store.ts`, #3696)
runtime: 1 s
also guarded by: `conversation-live-voice.spec.ts` (a spoken message said again while its Turn still runs)
decision: new (#3696)
