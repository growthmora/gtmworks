file: `whiteboards-work.spec.ts`
promise: A node of a whiteboard becomes a Task or a Plan card, or is joined to one, and shows how it is going (#5053, ADR 0092): each made once from its own form, its link back, a change there shown here within ten seconds, what the reader may not open, what is gone, the Plan board off, an Engine that does not answer, and how many requests a hundred joined nodes take.
runtime: 2 min
also guarded by: whiteboard-works.test.mjs, plan-board-whiteboards.test.mjs, plan-board-request-keys.test.mjs
decision: new (#5053)

## Cases

| `whiteboards-work.spec.ts` "at ${width} a node becomes a Task and another a Plan card, once each, and what changes there shows here" | stays | At 1440, 900 and 390 with long Arabic and English titles: Kanban's form and the card's, two presses, an answer lost after the press, and a status that arrives. |
| `whiteboards-work.spec.ts` "an address pasted on a node joins them; what is not theirs to read, gone, off, and unread each says so, and the work stays when a node or its board goes" | stays | Two people, a private Plan board on a shared whiteboard, the Add-on turned off and the Engine silent. |
| `whiteboards-work.spec.ts` "a board of a hundred joined nodes asks for them all together, and a hidden tab asks nothing" | stays | The requests of three rounds on the page's own clock counted, here and at the Engine. |

