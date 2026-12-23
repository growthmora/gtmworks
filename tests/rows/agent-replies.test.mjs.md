file: `agent-replies.test.mjs`
promise: The wake of an Agent's reply against the fake Engine (#1031, spec #1017): an Agent messages another from its team chat with the Engine's own message_agent, the reply comes back into its Bot Chat and nothing wakes it; the worker's check starts one Run in the asking Agent's own chat when the reply is its newest message, starts none before a reply came, none again for the same reply (in its memory, after the Run ran, and for a worker started afresh)
promise, and two passes at once replay the one Run by its key; a reply that landed before the asking turn stored its last words, more than a page of calls back, still starts its Run; the asked Agent is never woken; an Engine that does not answer wakes nothing and fails no pass.
promise, an Agent whose store was not written since its last pass is asked once, naming what it saw, and not listed again (#4302).
runtime: 0.2 s
also guarded by: team-chat-agents.spec.ts (the same exchange in the app, with the lane's worker)
decision: new
decision, extended (#4302)
