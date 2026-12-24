file: `agent-recall.test.mjs`
promise: gtmworks answers which past sessions an Agent may recall to a Company's own Engine alone, for that Company (ADR 0072): no key, another Company's key, a profile of nobody and an ask that is not one are refused before the database is asked, and a database that is down answers 503.
runtime: 0.2 s
also guarded by: plugin-recall.test.mjs (what the plugin does with the answer)
also guarded by, supabase/tests/agent_recall.sql (which sessions they are)
decision: new (#3902)
