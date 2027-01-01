file: `screen-log-outside.test.mjs`
promise: The Activity log's filter of what Agents changed outside is answered by the log's own route with those lines and no others, newest first, narrowed by whose, when and the older ones (#5939).
promise: A line of an Agent the reader does not see is not given, and a line leads to its chat, Team chat, Task or Routine only for a reader who may open it (#5939).
promise: An Engine that does not answer is said, and one from before the release has none (#5939).
runtime: 1 s
also guarded by: activity-log-outside.spec.ts (the screen itself)
decision: new (#5939)
