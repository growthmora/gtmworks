file: `older-migration-update.mjs`
promise: replays the installer's own `apply_migrations` twice on one database (ADR 0047, #1629): the first update applies a newer migration, the next one carries an older migration too and applies it, records both and applies the newer one no second time (tests/db.sh)
runtime: —
also guarded by: —
decision: helper
decision, new
