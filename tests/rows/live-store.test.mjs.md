file: `live-store.test.mjs`
promise: #1511: a send made from the composer before the transcript was drawn is counted by the store the two share, with the name of the Turn it started, so the transcript follows that Turn by its name; a send that named none leaves no name.
promise: #1940: the send's kept files, links and linked Conversations reach the transcript too, so Send again after a lost answer still holds the File the tab chose.
runtime: 0.1 s
also guarded by: tests/components/message-sending.test.tsx (a live read asks for the sent Turn by its name)
also guarded by; conversation-unsent.spec.ts (Send again with the file)
decision: new (#1511, #1940)
