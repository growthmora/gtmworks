file: `team-chat-words.test.mjs`
promise: A Team chat message sent with files (#2084) draws the Member's words with the Engine's `--- Context Warnings ---` and `--- Attached Context ---` blocks taken off, each cut anchored to the shape the Engine writes (docs/engine-probes/team-chat-file.md) and to the message's own `@file:` lines.
promise: A heading the Member typed or quoted in the Engine's shape stays theirs when no Engine block naming their files follows it, and a heading inside an attached file's text is never where the cut starts.
promise: The block naming where the Agent's tools open each file's copy in its work folder (#3255) is written after the Member's words and is never drawn, before the Engine's blocks or alone; a block in another shape (a path line too many, a path outside an Agent's attachments folder, a message with no files) stays the Member's words.
runtime: 0.1 s
also guarded by: team-chat.spec.ts (a Member attaches, pastes or drops a file on the Team chat page)
decision: new (#2084); the block of copies added (#3255)
