file: `components/queue-busy-again.test.tsx`
promise: A message of the queue above the box whose hand-off the server refused because a Turn still ran (`queueBusy`), while the page saw no Turn running, is handed over again after a wait of its own, under its key, and leaves the queue once taken (`app/conversation/composer.tsx`, #3535)
runtime: 1 s
also guarded by: `conversation-shelf.spec.ts` (a second Turn sent right after the first's reply, under the disorderly Engine)
decision: new (#3535)
