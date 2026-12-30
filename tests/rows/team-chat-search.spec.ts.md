file: `team-chat-search.spec.ts`
promise: At 1440, 900 and 390 px (#5082) a Member finds words another Member and the Agent said long ago in a Team chat, under long Arabic and English names with nothing running out of the row; the row opens the chat at that message, read back to and lit, and another result goes to its own while the chat is open.
promise: An Agent the person lost sight of is in no result, by name or by snippet; a message that is gone says so with its chat open.
runtime: 40 s
also guarded by: team-chat-search.test.mjs (which messages are found and for whom), components/team-chat-arrive.test.tsx (the arrival's own rules), components/command-search.test.tsx (the row)
decision: new (#5082)
| `team-chat-search.spec.ts` "at 1440 px a word said long ago in a Team chat is found, and its row opens the chat at the message" | stays | The whole path on a computer: the search as that person, the router's page, older pages read and the browser's scroll. |
| `team-chat-search.spec.ts` "at 900 px a word said long ago in a Team chat is found, and its row opens the chat at the message" | stays | The box and the chat as a tablet lays them out. |
| `team-chat-search.spec.ts` "at 390 px a word said long ago in a Team chat is found, and its row opens the chat at the message" | stays | The box and the chat as a phone lays them out. |
| `team-chat-search.spec.ts` "an Agent a person lost sight of is in no result, and a message that is gone says so with its chat open" | stays | Who is shown an Agent is the database's own answer, taken away between two searches. |
