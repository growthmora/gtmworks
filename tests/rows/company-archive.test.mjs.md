file: `company-archive.test.mjs`
promise: Auto-archive is set once for the whole Company (#3912): the choices are Off, 12 hours (0.5 day), 1, 3, 7 and 30 days and every Company string is in English.
promise: Reading every Agent's choice follows the Engine's own profiles; an Administrator's save writes `sessions.auto_archive`, `sessions.auto_archive_days` (0.5 for 12 hours) and `sessions.min_interval_hours` (1) into every profile, read back, with the existing archive row per Agent whose value changed, and the same choice again writes and logs nothing.
promise: A Manager is refused the Company control and an invalid choice writes nothing; an Agent whose Engine does not answer is named and the rest are saved, and the next save completes it.
promise: A new Agent made after the save starts with the main Agent's three keys, and not its other sessions keys.
runtime: 0.4 s
also guarded by: company-archive.spec.ts (the page, the Engine's sweep and the refusal)
also guarded by; supabase/tests/agent_settings.sql (the archive log's half day)
decision: new
