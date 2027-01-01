file: `agent-questions.spec.ts`
promise: A question an Agent leaves stands whole in its person's Inbox and in no other Member's; a press there sends one message in their name to the chat it came from, behind a Turn that runs, once from two browsers and never for words that have changed; an answer in the chat closes it; put off, it leaves the count and comes back; and it outlives a compaction, an Engine that started again and an archived chat (#5559, ADR 0103).
runtime: 45 s
also guarded by: components/question-cards.test.tsx (how the cards draw, at 390 px too)
also guarded by, plugin-questions.test.mjs (the tool's own code)
decision: new (#5559)

## Cases

| `agent-questions.spec.ts` "a question left in a private chat stands whole in its person's Inbox alone; a press there sends one message with it whole and a Turn begins" | stays | The Agent's tool, the database, the chat's card, two people's Inboxes, the message in the Engine's session and the Turn it starts, together. |
| `agent-questions.spec.ts` "while a Turn runs in that chat the answer waits in its queue, and two presses from two browsers send one" | stays | Two browsers signed in as one person over a Turn the fake Engine holds. |
| `agent-questions.spec.ts` "a chat opened again from the Inbox while its answer is still on the way follows the Turn it started, with no Try again, and a press of it from a page that still shows one starts nothing" | stays | The browser's own kept page of the chat, from before the answer, over the Turn the answer started, while the Inbox still waits to be told (#5897). |
| `agent-questions.spec.ts` "a press on words that have since changed sends nothing, says so and shows the new ones" | stays | A page that shows the earlier words while the Agent changes them in another. |
| `agent-questions.spec.ts` "an answer typed in the chat closes it, and Done says so; put off to tomorrow, one leaves the count and comes back with its words" | stays | The Agent's own closing in a Turn, Done, and the sidebar's count over the server's put-off. |
| `agent-questions.spec.ts` "a question outlives a compaction and an Engine that started again, and an answer brings its archived chat back" | stays | The Engine closed and started again under an open Inbox, and the archived mark on its session. |
| `agent-questions.spec.ts` "a question left in the Team chat waits on its writer, whom every reader sees, and its answer goes there in their name; a Turn that is nobody's leaves none" | stays | Two people signed in on one Team chat, and the answer sent there in its writer's name. |
| `agent-questions.spec.ts` "at 390 px the Inbox itself, with none, with fifty and with long ones in Arabic and English, does not scroll sideways and its buttons are 44 px high" | stays | The page with its navigation around the cards, over the server's own read of fifty. |
