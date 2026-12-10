file: `conversation-shape.test.mjs`
promise: The Conversation's code is a file per concern (#1753): no file of its Engine side (`lib/engine/turns.mjs`, `lib/engine/turns/`, `lib/engine/handle.mjs`)
promise, its server reads (`lib/conversations.ts`, `lib/conversation-messages.ts` and its folder)
promise, its page (`conversation.tsx`, `app/conversation-thread.tsx`, `app/conversation/`)
promise, its stylesheets (`app/shell.css`, `app/shell/`, `app/conversation.css`) or its tests (`tests/conversation-turns*`, the fake socket and its folder) is longer than 600 lines, so two tickets that change two concerns never edit one file; the failure names each long file and its length.
promise: `docs/conversation-code.md` names every one of those files, and `AGENTS.md` sends a session there.
runtime: 0.1 s
also guarded by: docs/conversation-code.md (which concern lives where)
decision: new (#1753)
