file: `agent-profile-leftovers-off.test.mjs`
promise: #1099 (spec #1089): removing an Agent deletes its profile in the Engine, so `agent_profile_leftovers` is switched off.
promise: No product code names it or the two functions that wrote and forgot it, proved red on the tree before it, where `lib/provider-keys.mjs` called `forget_agent_profile_leftovers`; the table is still made by the schema, its trigger is gone and no database function reads it; the ticket's two migrations drop no table and change no row of it.
runtime: 0.1 s
also guarded by: —
decision: new
