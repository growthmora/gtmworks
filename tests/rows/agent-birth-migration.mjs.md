file: `agent-birth-migration.mjs`
promise: replays the #701 migration's statement that marks every Agent an install already has born: an Agent asked for before the update is not born again after it, and one made after it is born for its requester once (tests/db.sh)
runtime: —
also guarded by: supabase/tests/lead_create_agent.sql (who marks an Agent born, once)
decision: helper
decision, new
