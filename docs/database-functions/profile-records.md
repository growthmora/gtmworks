# The records of a profile's set-up (12)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/profile-records-off.test.mjs`.

**Columns (6):** `agent_profiles.tools_confirmed`, `agent_profiles.tools_pending`, `agent_profiles.skills_shared`, `company_profiles.tools_confirmed`, `company_profiles.tools_pending`, `company_profiles.skills_shared`

**Functions (6):**

- `agent_profile_work`
- `company_profile_work`
- `forget_shared_space`
- `record_shared_skills`
- `shared_skills_active`
- `shared_skills_work`
