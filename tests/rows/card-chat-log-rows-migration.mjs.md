file: `card-chat-log-rows-migration.mjs`
promise: Replays the update that closes the old Activity log rows of a private Conversation tied to a Card (#4478, ADR 0072): a draft shown, a question answered, a step done and an archive are read by the Conversation's person and the Company's Administrators and no longer by a Manager or another Contributor who sees the Agent; the Card's own rows stay as they were, an install with no such row changes in nothing, and the log is permanent again after it.
runtime: —
also guarded by: —
decision: new (#4478)
