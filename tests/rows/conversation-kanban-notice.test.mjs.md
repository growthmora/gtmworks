file: `conversation-kanban-notice.test.mjs`
promise: The reader draws the Engine's Kanban notice as its own Engine line, its own Turn, over the Agent's answer, never as the person's message; and a row the Engine forwarded behind its own Turn (`desktop-forward-…`) is matched by its row, not by a run, so the kept send is drawn once (#2882).
runtime: 0.3 s
also guarded by: kanban-conversation.spec.ts (the notice and the forwarded message through the server and the page)
decision: new (#2882)
