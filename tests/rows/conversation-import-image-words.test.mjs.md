file: `conversation-import-image-words.test.mjs`
promise: A Conversation brought from another app (#2009) draws no image from a marker its log's user turn ends with: the Engine staged that image for another Conversation, so gtmworks keeps the `@image:` line as the person's words, and the rows a Run wrote in the shape `[Image attached at: …]` / `[screenshot]` are words too; an image the session's own Turn staged still draws, under the key the thread opens.
promise: On the fake Engine, a session the importer labelled `claude-code` trusts only the images staged at or after its start, and a session the socket made trusts every marker as it did.
runtime: 0.2 s
also guarded by: conversation-import.spec.ts (the same rule on a person's page, through the fake Engine)
decision: new (#2009)
