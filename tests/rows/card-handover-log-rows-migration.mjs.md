file: `card-handover-log-rows-migration.mjs`
promise: Replays the update that closes the old Activity log rows of a handover asked in a private Conversation tied to a Card (#5044, ADR 0072): the job's words are read by the Conversation's person and the Company's Administrators and no longer by a Manager or another Contributor who sees both Agents; a Channel's handover and the Card's own rows stay as they were, an install with no such row changes in nothing, and the log is permanent again after it.
runtime: —
also guarded by: —
decision: new (#5044)
