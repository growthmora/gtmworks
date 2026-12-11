file: `conversation-turns-steps.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, what a Turn's Steps and thinking say (split from conversation-turns.test.mjs, #1753).
promise: A Step carries Hermes's own label from the socket's `labels` (#1329): a connected app's call its label, a built-in tool called directly none and its name, and the bridge's tool_call one Step for each call it carries, each with its own label and raw preview, ending as its own answer as the session's read draws it; one refused or failed as a whole fails each call it carried.
promise: The model's reasoning is the Turn's thinking, timed from the Turn's start to its last words of thought and kept with its end, read back by the row of the message it answered, a Turn with no reasoning has none, and thinking played back after a drop, or of a Turn begun before this process saw its start, keeps its words but no time (#1487).
promise: A Step opens to its arguments as it starts and to its answer and time as it ends, a bridge call's each to its own, with a key left out of both, and what a live Turn's Steps open to is held up to its budget, past which a Step opens once the reply is in (#1475).
promise: A Turn keeps when it began and each Step when it started, a reader joining mid-way is told how long each has run, a reader that opened before its Turn began is told its time as it begins, with no Step, a long Turn whose oldest events are let go keeps its start, a Turn begun live while the missed events are asked for keeps its start, and a Turn or Step heard only in a playback keeps no start (#1549).
promise: A failed Step carries the first line of the Engine's error so its row says why without opening, and a failed call with no error text carries none (#1640).
promise: The time the lists date the Conversation's row by is the last act heard live, one heard while the missed events were asked for included, never a playback with no time of its own and never the model a finished Turn was served by (#2050).
runtime: 1 s
also guarded by: conversation-socket.spec.ts (the same Turn on a person's page)
also guarded by, step-detail.test.mjs (what a Step opens to)
decision: thinking (#1487)
decision, labels (#1329)
decision, Step detail (#1475)
decision, running time (#1549)
decision; split by concern (#1753)
