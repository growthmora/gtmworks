file: `removed-names.json`
promise: The tables and database functions of each feature spec #926 switches off, one entry per feature with the ticket that switched it off: the rule record's `agent_rules` and its functions (#929)
promise; the request queues' `lead_agent_requests`, `agent_access_requests` and `agent_change_proposals` and their functions (#930).
promise: Kept beside the check that keeps them out of the product; the removal spec reads it to name what it drops (ADR 0036 item 6).
runtime: —
also guarded by: removed-off.test.mjs
decision: new
