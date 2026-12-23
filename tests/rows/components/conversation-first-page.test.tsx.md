file: `components/conversation-first-page.test.tsx`
promise: A private Conversation's first messages and their steps come with its page (#3028, #4152): the newest page the server read while rendering is drawn before the browser's own read answers; a Conversation the server found empty is drawn empty at once, never as the placeholder; a server read that failed draws nothing of its own and the browser's read draws the page; with no server read the page waits for the browser's own read, as before. The page's HTML hydrates without a mismatch, and the transcript that takes its place draws the server's page rather than an older read this tab kept, while a chat reached inside the page draws the kept read at once.
runtime: 3 s
also guarded by: member-load.spec.ts (First visible real messages at 1 and 3 Members, docs/measurements/member-load.md)
decision: new (#3028)
decision, extended (#3028, full suite): a reload hydrated from the page's HTML draws the server's page.
