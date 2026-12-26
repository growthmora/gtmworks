file: `carried-check.test.mjs`
promise: A message names a board, a Task or a node only when its sender may see it now, and in a chat other people read only when every one of them may; one refused refuses the whole message, and a read that failed is never taken for a yes (#5173).
promise: A Plan board is named only while the chat's Agent is on it, and one that is not says who may add it there (#5173).
promise: The names and the words come from what holds them, never from the page (#5173).
runtime: 0.3 s
also guarded by: carried-boards.spec.ts (the real Plan board, database and page)
decision: new (#5173)
