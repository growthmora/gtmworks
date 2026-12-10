file: `agent-removal.test.mjs`
promise: #1099 (spec #1089): removing an Agent removes it for good, the Engine first.
promise: The database names the profile with its own refusals (the main Agent, an Agent not found, a person who is not the Owner, any other failure) before the Engine is asked anything; the Engine deletes that profile and no other, then one database call removes the row and its Conversations; a profile the Engine has already lost is removed all the same; an Engine that refuses, fails, is down or is none changes nothing and says which; an Agent keeping no profile of its own deletes nothing in the Engine; a removal the database then fails says so and finishes when asked again.
runtime: 0.2 s
also guarded by: supabase/tests/agent_removed_for_good.sql (the refusals, the row and every Conversation with it gone in one call, the Activity log's entry and the Look's kept name)
also guarded by, tests/hermes-agents.spec.ts (the confirmation that names what goes)
decision: new
