file: `conversation-unsent.spec.ts`
promise: A send whose prompt.submit answer is lost and whose message the session never receives (#1940): the page draws it as not sent, with its words and the line saying it may then appear twice and "Send again", and nothing is sent on its own; a press sends the words and the file the tab still holds once, as a new Turn; after a reload the words are still offered and a press sends them once.
runtime: 110 s
also guarded by: components/message-sending.test.tsx (a lost send the session holds draws no Send again)
also guarded by, conversation-turns-send.test.mjs (the holder's lost end)
decision: new (#1940)

## Cases

| `conversation-unsent.spec.ts` "a lost send offers Send again with its words and file, sends only on the press, and offers its words again after a reload" | stays | New (#1940): two Conversations on the fake Engine whose `prompt.submit` is never answered or taken, the lost Turn's end from the holder, and the page's Send again with the file the tab holds, then after a reload with the words alone. |
