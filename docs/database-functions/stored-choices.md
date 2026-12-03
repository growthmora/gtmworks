# The Company's old stored choices (17)

Generated from `supabase/schema.sql`, `supabase/register.json` and `tests/database-offenders.json` by `node scripts/database-functions.mjs write`; never edit it by hand. Back to [the index](../database-functions.md).

Guarded by `tests/old-company-choices-off.test.mjs`.

**Tables (3):** `company_fallback_models`, `company_provider_models`, `provider_names`

**Columns (4):** `agent_profiles.model_choice`, `agent_profiles.learning_mode_choice`, `company_profiles.model_choice`, `company_profiles.learning_mode_choice`

**Functions (7):**

- `company_learning_modes`
- `fallback_model_work`
- `rename_provider`
- `set_agent_learning_mode`
- `set_agent_model`
- `set_company_fallback_model`
- `set_provider_model`

**Policies (3):** `company_fallback_models.company_fallback_models_read`, `company_provider_models.company_provider_models_read`, `provider_names.provider_names_members_read`
