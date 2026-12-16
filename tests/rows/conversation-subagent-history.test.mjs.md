file: `conversation-subagent-history.test.mjs`
promise: #3534: a Conversation whose Agent ran sub-agents is drawn from its own session's whole history: the page's read (readSessionMessages with gtmworks's plugin, then pageMessages), joined by the Conversation store's rules (the newest page, the page before, the newest again on a refresh) and the reply wait_for_reply picks from a 20-row read (replyOfTurn), newest or bound to the person's last row, stay the continuation's, every row once and in order, when an empty unmarked sub-agent appears between the reads, and when its mark comes back before the refresh, for a parent of 50, 52, 98, 100 or 150 rows.
runtime: 0.5 s
also guarded by: tests/hermes-session-messages.test.mjs (the read alone), tests/outside-assistant-mcp.spec.ts (a two-page parent through wait_for_reply, read_messages and the page)
decision: new (#3534)
