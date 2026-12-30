file: `agent-question-words.test.mjs`
promise: An answer pressed in the Inbox is sent with its question whole and quoted, and no word of the Agent's in it, a pressed answer's included, is a reference the Engine opens; what the person typed is sent as they typed it (#5559, ADR 0102).
runtime: 1 s
also guarded by: agent-questions.spec.ts (the message as the chat gets it)
decision: new (#5559)
