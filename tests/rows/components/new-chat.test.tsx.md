file: `components/new-chat.test.tsx`
promise: A new chat reads the provider's limit and whether there is any model after it is drawn (#4909): each line comes with its own answer, above the box, whose words, place and focus stay
promise; a read that could not tell draws no line, nor does one kept from before, and a Viewer asks for none.
promise: First run says all is set only once the Engine says there is a model (#4909).
runtime: 2 s
also guarded by: chat-engine-wait.spec.ts (on the app, with a held Engine)
also guarded by, components/agent-empty-chat.test.tsx (the limit line's words and reset)
decision: new (#4909)
