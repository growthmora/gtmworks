file: `components/conversation-labels-streaming.test.tsx`
promise: The labels read (`app/conversation-labels.tsx`) lands for its readers without a new context value, so a Suspense boundary under the labels provider whose content the server still holds for React's reveal, as Settings → Your account's note is, waits for the server's copy and is never drawn again in the browser beside it, every id of it then held twice; and a reader of the labels inside a boundary not yet hydrated hydrates with what the server drew, then draws the read that landed meanwhile, with no hydration mismatch (React error 418) (#3966)
runtime: 1 s
also guarded by: `settings-reveal-held.spec.ts` (Your account holds each id once while its note waits for its reveal)
decision: new (#3966)
