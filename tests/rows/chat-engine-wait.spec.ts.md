file: `chat-engine-wait.spec.ts`
promise: An Agent's new chat never waits on the Engine (#4909, ADR 0030): with the fake Engine holding every read, the chat of an Agent, and of the main Agent of a Company past its first Conversation, is drawn and typed in, and so is the ready-made gallery's search
promise; the provider's limit and the no-model line appear once the Engine answers, with the words, the focus and the box's place as they were, and neither shows while it does not answer.
promise: `?tab=` opens the details on the tab it names, though the page hands them over unread (review of #4944).
promise: The opening writes its `new_chat_opened` line with its step times.
runtime: 40 s
also guarded by: components/new-chat.test.tsx (each line on its own)
also guarded by, lead-opening.spec.ts (an Owner's first visit still finds Lead's opening)
also guarded by, no-model.spec.ts (the no-model line by Role)
decision: new (#4909)

## Cases

| `chat-engine-wait.spec.ts` "with the Engine held, the new chat of an Agent is drawn and typed in, and the limit line comes once it answers" | stays | Only the whole app with a held Engine shows the server's page leaving before the Engine answers. |
| `chat-engine-wait.spec.ts` "with the Engine held, the new chat of the main Agent is drawn and typed in, and the limit line comes once it answers" | stays | The main Agent's page is the one that may ask for a model on the server (#434): the database must settle it first. |
| `chat-engine-wait.spec.ts` "with the Engine held, the ready-made gallery opens and is searched, and its limit line comes once it answers" | stays | The gallery's marks are streamed by the server from the Engine's sessions, which only the app does. |
| `chat-engine-wait.spec.ts` "a Company with no model says so once the Engine answers" | stays | The line is read through the route, with a Manager's own session. |
| `chat-engine-wait.spec.ts` "an Engine that never answers leaves the chat open and typed in, with neither line" | stays | Only the whole app with a held Engine shows the page is whole without an answer. |
| `chat-engine-wait.spec.ts` "a new chat's address opens the details on the tab it names, whose reads the page does not wait for" | stays | The tab goes from the address through the server's page to a panel whose details are still a promise, which only the app does. |
| `chat-engine-wait.spec.ts` "a new chat's opening writes its step times to the web log" | stays | The line is written by the server once the response has gone; only the running app writes it. |
