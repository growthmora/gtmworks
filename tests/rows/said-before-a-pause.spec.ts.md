
## Cases

| `said-before-a-pause.spec.ts` "integration: in a Conversation the words written before a question are the Agent's message above its card while the Run waits, and once after the answer and a reload" | removed | #883: it ran the old closer (`lib/conversation-runs.mjs`, deleted) and read the words from the old record's card. On the Engine the page draws a question from the live Run (`conversation-steer.spec.ts`) and drops the words beside a tool call as interim narration (`conversation-read.spec.ts`), so the words before a clarify call are not shown: reported for its own issue. |
| `said-before-a-pause.spec.ts` "integration: in a Channel the words written before a question are the Agent's message above its card while the Run waits, and once after the answer and a reload" | removed | Channels are switched off (#922): the Channel page, its routes and its run layer are gone; the Channel tables and their database tests stay until the removal spec. |
