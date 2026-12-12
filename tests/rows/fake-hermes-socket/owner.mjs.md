file: `fake-hermes-socket/owner.mjs`
promise: helper of `fake-hermes-socket.mjs` (#2882): the gateway's own Turn in a Conversation's session, as Hermes's Kanban wake runs it (`gateway/wake.py`), and a socket send meanwhile forwarded to its queue (`tui_gateway/owner_forward.py`): answered `queued` and `forwarded`, told in `session.info`'s `pending_submissions`, written as a `desktop-forward-…` row with `message.start` and `message.complete` only
runtime: —
also guarded by: `kanban-conversation.spec.ts`
decision: helper
decision, new (#2882)
