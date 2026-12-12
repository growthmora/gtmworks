file: `first-run-db.test.mjs`
promise: The first-run reset and seed restore run in fail-fast transactions; a reset that meets a deadlock is run again whole, five tries at most, and any other failure is raised at once (#326).
promise: A local query reads its rows as one JSON array from psql in the lane's database container, a tenth of a second each, not from the Supabase CLI (#2833).
runtime: 0.6 s
also guarded by: —
decision: keep
decision, extended (#2833)
