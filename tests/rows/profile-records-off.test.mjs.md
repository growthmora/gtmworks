file: `profile-records-off.test.mjs`
promise: The records of what was written and confirmed on a profile, and of the shared space, are switched off (#1057, spec #1054): no product code (app, components, lib, the worker, the server) names a profile's set-up flags (`tools_confirmed`, `tools_pending`, `skills_shared`) or the work and record functions that kept them (`company_profile_work`, `agent_profile_work`, `shared_skills_work`, `record_shared_skills`, `forget_shared_space`, `shared_skills_active`)
promise, proved red on the tree before it, which named them in `lib/company-profiles.mjs` and `lib/shared-skills.mjs`.
promise: Every listed name is still made by the schema, and the ticket's two migrations, its first step and its cutover, drop nothing and delete no row.
runtime: 0.1 s
also guarded by: —
decision: new
