file: `components/projects-streaming.test.tsx`
promise: The projects read (`app/projects.tsx`) lands for its readers without a new context value, so a Suspense boundary under the projects provider whose content the server is still streaming in, as a Conversation's transcript is, waits for its streamed content and is never drawn again in the browser beside it, its first messages then shown twice; and a reader of the projects inside a boundary not yet hydrated hydrates with what the server drew, then draws the read that landed meanwhile, with no hydration mismatch (React error 418) (#3535)
runtime: 1 s
also guarded by: `conversation-wake-word.spec.ts` and `conversation-live-voice.spec.ts` (one Agent reply on a Conversation opened under the disorderly Engine), `conversation-list.spec.ts` (no page error on an opened Conversation)
decision: new (#3535)
