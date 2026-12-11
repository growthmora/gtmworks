file: `question-picks.spec.ts`
promise: On the app with the lane's fake Hermes (#648): an Agent asks with clarify a question where several may be picked; its card draws every choice, two of four picked and sent reach Hermes as the one JSON array it decodes for multi_select, and the card shows both picks with their checks; typed words answer the next such question as written (in the multi_select array) and are shown on its card.
promise: The Conversation is its Agent's Engine session (#883) and each message a Turn on its socket (#1511): the card is the Turn's, the answers are read on the Engine's session, and nothing of it is kept in gtmworks.
promise: A channel's case (#651) left with Channels (#922).
runtime: —
also guarded by: supabase/tests/question_picks.sql (the picks kept, refused and logged)
also guarded by, conversation-turns-requests.test.mjs (the answer's clarify.lock)
also guarded by, components/question-card.test.tsx (the toggles, Send and the answered rows)
also guarded by; supabase/tests/channel_question_picks.sql (a channel's picks, #651)
decision: new (#648)

## Cases

| `question-picks.spec.ts` "a several-pick question draws its choices: two of four picked are sent as one answer and shown with their checks, and typed words answer the next" | stays | Changed (#1511): the question is the Turn's clarify call, played from the message's own lines on the Engine's socket, and the answers are read as the session's tool rows, not a Run's answer route; the typed words reach the Engine as written in the one array its multi_select decodes, as a socket Turn's answer gives them (#1677), was the words alone; and the box keeps Send, not Queue, while the Turn waits on the question its words answer. A journey across the card, the route and the Engine's clarify request of the Conversation's Turn: only the whole app sends the picks a person made to the Turn that waits. |
| `question-picks.spec.ts` "a channel's several-pick question keeps its card: two of four picked are sent as one answer and shown with their checks" | removed | Channels are switched off (#922): no channel Run asks a question. |
