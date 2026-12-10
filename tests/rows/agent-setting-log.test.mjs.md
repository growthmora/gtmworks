file: `agent-setting-log.test.mjs`
promise: One changed Agent setting is one Company log row however often its save is tried (#1545): a save the Engine took records its row as owed and writes it, and the row clears the mark; a save that changed nothing on a setting never logged writes no row; a row whose write failed is completed by the same save again, with the value last logged before it (never the value the Engine holds now)
promise, even when an older row already holds that value; a change back to a logged value is one more row; About and Voice keep a digest and never their text or a value before them, and a row a failed write left is completed with none; a log the database refused to read is no answer and a refused row stays owed; a page field is logged by `log_agent_setting` and an Engine key by `log_engine_setting`.
runtime: —
also guarded by: the six setting tests under `tests/`
also guarded by; `supabase/tests/agent_settings.sql` and `supabase/tests/engine_settings.sql` (the database's rules, including that a secret-like value never reaches the rows owed)
decision: new
