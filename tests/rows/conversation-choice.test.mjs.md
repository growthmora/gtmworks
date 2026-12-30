file: `conversation-choice.test.mjs`
promise: One Conversation's model and thinking level (#5604, ADR 0111) are picked on its Engine session alone, for its next Turn: the Agent's profile and its other Conversations stay as they were, also on a profile that keeps its switches; both go back to the Agent's in one act; what the session cannot take, and any pick while a Turn runs, sends nothing; a pick waits for the session's agent; a refusal comes back in the Engine's words; a model that is gone gives way to the Agent's, both named; and no model list is read to open a Conversation or send.
runtime: 0.6 s
also guarded by: conversation-choice.spec.ts (who has the control, in a browser); engine-probes/conversation-choice (the pinned Engine)
decision: new (#5604)
