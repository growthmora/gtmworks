file: `team-chat-marks.test.mjs`
promise: How a message that answers another travels in a Team chat (#5083): its words, its cites and the message it answers come back as they were, in Arabic and English; the Agent reads who wrote that one and its first 500 characters, as reference material and no new instruction; the reactions told are one line. The same marks typed by a person are words, never another person's message nor a reaction, and nothing quoted ends early or reaches the Engine as a reference.
promise: A preview and a search excerpt, cut anywhere, show the person's words and never the form.
runtime: 0.2 s
also guarded by: team-chat-reactions.test.mjs (what the server sends and draws), team-chat-answers.spec.ts
decision: new (#5083)
