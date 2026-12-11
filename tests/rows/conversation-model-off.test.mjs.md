file: `conversation-model-off.test.mjs`
promise: A Conversation's own model is switched off (#1095, spec #1089): no product code reads its two dead columns or names the two functions that set and refused it, the four columns stay in the schema with the previous release's functions, and the first step and the cutover drop nothing.
runtime: —
also guarded by: supabase/register.json (the columns beside `conversations`)
also guarded by; docs/database-functions/ (the group's page of its columns and functions)
also guarded by; supabase/tests/conversation_send.sql (a send answers no model)
decision: new
