file: `activity-log-outside.spec.ts`
promise: Through both doors, at 1440 and 390, the Activity log's "Changed outside" shows what Agents did in Apps and nothing else, and a line opens its details and leads to the chat it was done in; a Member who may not read that chat gets no link (#5939).
promise: Empty, and not read from the Engine, are each said, and the second is asked again (#5939).
runtime: 20 s
also guarded by: screen-log-outside.test.mjs (whose lines a reader is given)
decision: new (#5939)

## Cases

| `activity-log-outside.spec.ts` "what Agents changed outside is a filter of its own, whose line opens its details and leads to its chat, at 1440" | stays | New (#5939): the filter chosen on the real screen, its address, its lines and none of the log's rows, the details opened and the way to the chat. |
| `activity-log-outside.spec.ts` "what Agents changed outside is a filter of its own, whose line opens its details and leads to its chat, at 390" | stays | New (#5939): the same on a phone, where nothing is wider than the screen. |
| `activity-log-outside.spec.ts` "a Member who may not read the chat is led nowhere by its line" | stays | New (#5939): who may read a chat is the database's to say, so only a real session shows the line with no link. |
| `activity-log-outside.spec.ts` "with nothing changed outside the filter says so, and an Engine that does not answer is said and asked again" | stays | New (#5939): the page's own empty and unread states, and the way back from the second. |
