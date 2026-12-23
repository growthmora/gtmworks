file: `team-chat-files.test.mjs`
promise: The files an Agent names in a Team chat (#4445, ADR 0028) are drawn from the Bot Chat's session under each message, an image an image and an HTML page a plain file, with no path in the words: a reply, a Routine's result, the words of a stopped Turn, this Agent's own message to another and another Agent's message, each read with the folder of the Agent that wrote it; a profile the reader is not shown hands nothing over.
promise: A reply of files alone is a reply: it is drawn, closes the Turn and answers the message above it.
promise: A file of the Agent's `attachments/` folder is named as one that could not be attached and has no key.
promise: The route serves a file to a Member and a Viewer who may read the chat, an HTML page as a download; an outsider, a person signed out, a Member who is not shown the Agent, a key no message holds and a file of `attachments/` get one same 404 with nothing read from the Engine; a stopped work sandbox answers 503.
runtime: 0.8 s
also guarded by: team-chat.spec.ts (the chat in the browser)
also guarded by, conversation-file-route.test.mjs (the answer's headers, `Range` and ETag)
decision: new (#4445)
