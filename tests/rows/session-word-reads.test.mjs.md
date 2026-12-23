file: `session-word-reads.test.mjs`
promise: What a Conversation ended with is asked once a session, and again only when that session moved or a Turn was heard in it, so nothing is asked while an Agent's store is not written to (#4434); a Turn heard since ends a question at once, and what it left is asked for again once the list was read after it; more than 200 sessions go in further requests; a failed ask, or a stopped Engine, leaves every answer as it was and is tried again after 15 seconds.
runtime: 0.1 s
also guarded by: sidebar-waiting.spec.ts (the same through the whole app)
decision: new (#4434)
