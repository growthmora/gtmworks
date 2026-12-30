file: `plugin-company-archive.test.mjs`
promise: The plugin's make path copies the Company auto-archive keys (`sessions.auto_archive`, `sessions.auto_archive_days`, `sessions.min_interval_hours`) from the main Agent's profile into a new Agent's profile (#3912); what else a new Agent takes is new-agent-settings.test.mjs.
runtime: 0.2 s
also guarded by: company-profiles.test.mjs (the worker's make path)
decision: new
