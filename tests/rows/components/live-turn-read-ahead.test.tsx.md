file: `components/live-turn-read-ahead.test.tsx`
promise: A Conversation's session read that already holds the open Turn's reply, before the live read told that Turn's steps, words or end, draws the reply once and no live turn of that Turn beside it (#3028: the Engine stores a reply as its Turn ends, and its events can reach the page after); a read that holds only an earlier Turn's reply keeps the live turn of the Turn working on a newer row.
runtime: 3 s
also guarded by: conversation-socket.spec.ts (the usage case, replayed under FAKE_ENGINE_DISORDER=20261211-1)
decision: new (#3028)
