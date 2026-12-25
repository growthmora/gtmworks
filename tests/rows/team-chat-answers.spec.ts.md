file: `team-chat-answers.spec.ts`
promise: Two Members of a Team chat on their own screens (#5083): a message answered, with a file and a cite, says whose is meant on both and after a reload, and goes back to it further back than what is loaded; two reactions put at the same moment both show by name with no reload, start no Turn and are told to the Agent once. A Viewer sees both, and the server refuses theirs.
runtime: 60 s
also guarded by: components/team-chat-answers.test.tsx, team-chat-reactions.test.mjs
decision: new (#5083)
| `team-chat-answers.spec.ts` "a reply to a Member's message and to the Agent's says whose is meant on both screens and after a reload, with a file and a cite, and goes back to it" | stays | What the Engine was sent, the file's own way and the older pages need the whole stack. |
| `team-chat-answers.spec.ts` "two Members react at the same moment and both see both by name without a reload; no Turn starts, and the next message tells the Agent once" | stays | The table, its policy and three signed-in people at once. |
| `team-chat-answers.spec.ts` "on a phone, by finger: a tap opens a message's row, Reply and the sheet of six answer it, and a tap on a chip names who put it" | stays | A finger has no hover, and the sheet is the phone's own. |
