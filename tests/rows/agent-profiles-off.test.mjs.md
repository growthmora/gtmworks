file: `agent-profiles-off.test.mjs`
promise: #1097 (spec #1089): an Agent's profile is named once, in its own row.
promise: No product code names `agent_profiles` or the previous release's Look functions that read an Agent's template, and none reads `hermes_agents.template`, proved red on the tree before it, which read the template in `app/c/[slug]/chat/[[...agent]]/page.tsx`, `lib/sidebar.mjs` and `lib/ready-roles.ts` and called `ready_made_looks`; one function, `agent_own_profile`, gives an Agent's own profile from its row and every function that read the old record uses it; the table, its columns and the functions are still made by the schema, and the ticket's two migrations drop no table or column and change no row.
runtime: 0.1 s
also guarded by: —
decision: new
