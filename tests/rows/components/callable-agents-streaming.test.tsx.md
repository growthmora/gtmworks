file: `components/callable-agents-streaming.test.tsx`
promise: The provider of the Agents a composer can call (`app/conversation-composer.tsx`) hands down no new context value as the page hydrates or when an Agent's name is saved, so a Suspense boundary under it whose content the server still holds for React's reveal, as a Conversation's transcript is, waits for the server's copy and is never drawn again in the browser beside it (#4031)
runtime: 1 s
also guarded by: `conversation-read.spec.ts` (a long Conversation's one transcript on an open and a reload), `components/message-box.test.tsx` (a saved name shows in the composer's lists)
decision: new (#4031)
