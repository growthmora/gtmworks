file: `webhook-log.test.mjs`
promise: The Activity log's line of an act on a webhook on an Agent's page is tried again under one key when the write fails, and one that cannot be written is said in the server's log and throws nothing, as the Engine has done the act already (#5335).
runtime: 1 s
also guarded by: supabase/tests/agent_page_webhook_acts.sql (the line itself, and that a Manager writes none), agent-webhooks.spec.ts (the lines on the page)
decision: new (#5335)
