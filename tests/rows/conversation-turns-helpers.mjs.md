file: `conversation-turns-helpers.mjs`
promise: helper: what the Turns' node tests (`conversation-turns-*.test.mjs`, split by concern in #1753) share: each file's one fake Engine (`fake-hermes.mjs`) with its chat profile, a switched-on provider that serves its model (#2103)
promise, and the connection to it, made before its first case and closed after its last, every case starting with no Turn held and no listener left; the polled wait, a Conversation's events in their own words, the live session of a stored one, and the makings of the attachments', requests', sub-agents', retry's, restart's and import's cases.
runtime: —
also guarded by: —
decision: helper
decision, new (#1753)
