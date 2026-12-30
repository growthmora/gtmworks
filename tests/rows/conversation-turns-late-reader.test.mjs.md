file: `conversation-turns-late-reader.test.mjs`
promise: A reader who opens a Conversation in the middle of a Turn is told where it stands, one view with every call so far, and holds what a reader from its start holds: a landed steer, an open question and the call still running (#5220).
promise: The thinking and the words so far come to such a reader as one line each, then each new one as it comes, and a message is told with how long ago it was sent (#5220).
runtime: 0.6 s
also guarded by: components/message-row-rewritten.test.tsx (on screen)
decision: new (#5220)
