file: `old-board-dropped-migration.mjs`
promise: replays #1296's cutover on the migrated database: its guard stops an installer from before ADR 0023 and lets another cutover in the same transaction pass; a Waiting item naming an old Card is deleted, with a Conversation or without, and one naming none is kept; the Activity log keeps every row naming an old Card, and the Owner reads them with what each says (tests/db.sh)
runtime: —
also guarded by: —
decision: helper
decision, new
