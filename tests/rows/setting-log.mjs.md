file: `setting-log.mjs`
promise: Helper, no tests of its own: a Company log and the rows it owes, as a node test answers them (#1545)
promise, where each `log_agent_setting`/`log_engine_setting` call is kept as the row it would write and clears the mark it was owed, `mark_agent_setting_row` records the row a save owes, `agent_setting_logged` answers the newest value logged and the value still owed for one field or setting, and a write or a read the test asks for fails once.
runtime: —
also guarded by: every test that saves an Agent setting: `agent-about.test.mjs`
also guarded by, `agent-voice.test.mjs`
also guarded by, `agent-effort.test.mjs`
also guarded by, `agent-archive.test.mjs`
also guarded by, `agent-models.test.mjs`
also guarded by, `engine-settings.test.mjs`
also guarded by, `agent-setting-log.test.mjs`
decision: new
