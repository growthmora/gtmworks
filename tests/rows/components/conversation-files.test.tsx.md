file: `components/conversation-files.test.tsx`
promise: A Conversation's Files tab (#1331, design-reference: filesTabHTML's rows): read from its own route once shown, it lists the files newest first as the Files section's rows, each with its name, its kind, its size where it has one and its day, opening by the thread's own file route (a picture in its own tab, any other file downloaded)
promise; a file that cannot be read now or that is gone says so by its name and is no link; no files and an unreadable Engine each say so, in English and Arabic.
runtime: 3 s
also guarded by: conversation-engine-files.spec.ts (the list read from the fake Engine's session)
decision: new
