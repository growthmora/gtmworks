file: `team-chat-mentions.spec.ts`
promise: Several people on their own screens (#5084): a Member mentioned in a Team chat is told once in the bell and on their browser, with the Plan board off, and both lead to the message further back than what is loaded; with the chat on their screen it is read already and nothing is sent. A Viewer is led to theirs and cannot write; a Member who does not see the Agent is in no list and refused by the server; one who left keeps their name in the old messages.
runtime: 60 s
also guarded by: components/team-chat-mentions.test.tsx, team-chat-mentions.test.mjs, team-chat-reactions.test.mjs
decision: new (#5084)
| `team-chat-mentions.spec.ts` "a Member mentioned by keyboard is told once in the bell and on their browser, and each leads to the message far back in the chat" | stays | What the Engine was sent, the rows, the push the server tried and the older pages need the whole stack. |
| `team-chat-mentions.spec.ts` "with the chat open and visible the mention is read already and no notification is sent; a Viewer is led to theirs and cannot write; one who may not read the chat is refused by the server" | stays | Three signed-in people, and what their open pages tell the server. |
| `team-chat-mentions.spec.ts` "the list, a sent mention and the bell are right at 390, 900 and 1440 px; a Member who left keeps their name in the old messages and is in no list" | stays | The page's real widths, and the database's own answer of who left. |
| `team-chat-mentions.spec.ts` "on a phone, by finger: a tap on a name in the list mentions them, and a tap on the bell's line opens the message" | stays | A finger's press on the list keeps the box's focus only in a real touch page. |
