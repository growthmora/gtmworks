file: `migration-rpc-arguments.test.mjs`
promise: PostgREST matches every named rpc argument to a function parameter, so a key no migration names makes the call miss its function: every literal `db.rpc('name', {...})` in `lib/` and `app/` is checked against the signatures the migrations create, overloads kept, and the worker's record of a profile it made is pinned to the two arguments its migration names, with no sub-agents choice (#352 review, #1055).
runtime: 0.2 s
also guarded by: company-profiles.test.mjs (the record call and its read-back)
also guarded by; supabase/tests/agent_profiles.sql (the function's refusals)
decision: new
