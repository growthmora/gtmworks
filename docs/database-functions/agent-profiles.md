# The second record of an Agent's profile (28)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/agent-profiles-off.test.mjs`.

**Tables (1):** `agent_profiles`

**Columns (3):** `agent_profiles.subagents`, `company_profiles.subagents`, `hermes_agents.template`

**Functions (24):**

- `agent_look_auto`
- `agent_move_work`
- `agent_profile_work`
- `agent_role_temperament`
- `agent_soul_rules_all`
- `agent_soul_rules_work`
- `begin_agent_profile_move`
- `begin_agent_tools`
- `begin_profile_tools`
- `company_learning_modes`
- `forget_company_profile`
- `forget_shared_space`
- `give_agent_look`
- `lead_create_agent`
- `move_agent_profile`
- `ready_made_looks`
- `record_agent_profile`
- `record_agent_profile_made`
- `record_profile_tools`
- `record_shared_skills`
- `set_agent_learning_mode`
- `set_agent_model`
- `set_agent_subagents`
- `shared_skills_work`
