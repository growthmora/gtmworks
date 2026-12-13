file: `plugin-skill-locks.test.mjs`
promise: #2983: the plugin reads a profile's or a shared space's own lock record (`skills/.usage.json`, Hermes `tools/skill_usage.py`) and answers, for each Skill whose record carries `locked`, whether it is locked; a Skill never locked there is left out, so a lock that never landed is told from one a person took off.
promise: A record that cannot be parsed raises rather than reading as "never locked", only `co-`, `ag-` and `cs-` profiles are read, each under its own profile scope, and the route answers 422 for a bad target and 500 for an unreadable record. The plugin's Python runs with a stand-in scope and record file, so no Engine is needed.
runtime: 0.1 s
also guarded by: `profile-cleanup.test.mjs` (a later start finishes an unfinished lock and keeps an unlock, through the fake Engine's route)
decision: new
