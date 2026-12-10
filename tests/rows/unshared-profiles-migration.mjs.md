file: `unshared-profiles-migration.mjs`
promise: replays #1074's update on the migrated database: before the cutover the work function says the list is not taken; an install that already ran #1057 lists nothing; the update that brings #1057 lists, from the previous release's own record, the Company's own profile and each Agent profile it had made and not yet pointed at the shared Skills folder, with the folder, and not one it shared, had not made or whose Agent is gone; each is recorded once and not listed again, and no flag is read after the cutover (tests/db.sh)
runtime: —
also guarded by: —
decision: helper
decision, new
