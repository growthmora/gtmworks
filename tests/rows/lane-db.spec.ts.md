file: `lane-db.spec.ts`
promise: A spec reads and writes its lane's database through one pool of connections per worker (`tests/lane-db.mjs`), not a `docker exec` of psql per query, and gets what psql printed: `laneRowsAsync` the rows of psql's `json_agg`, `laneRunAsync` every statement's rows as `psql -At` prints them (#3655)
promise; each call starts a new session, so nothing a call sets or leaves open reaches the next, and an error answers with psql's `ERROR:` text (#3655)
promise; fifty pooled reads take under a fifth of fifty `docker exec` reads (19 ms against 4,025 ms measured, #3655)
promise; a lock or a row held in a transaction is held until what was asked waits for it, or until the work beside it is done, and a test that fails takes it back (#4772)
runtime: 4.5 s
also guarded by: blocking-calls.test.mjs (no spec reads the database with a synchronous child process)
decision: new (#3655)

## Cases

| `lane-db.spec.ts` "the pooled reads answer what psql printed, each session starts new, and a failed one leaves the next unharmed" | stays | Only the lane's own database shows that the pool answers byte for byte as the psql every spec read with before: the same rows through `json_agg`, the same `-At` text of several statements, a fresh session after a session setting, a temporary table, an error and a transaction left open (#3655). |
| `lane-db.spec.ts` "fifty pooled reads take a small part of fifty docker execs of psql" | stays | The speed the pool exists for, measured on the lane against the `docker exec` path it replaced (#3655). |
| `lane-db.spec.ts` "what a session holds is held until what was asked waits for it, and is let go by a test that fails (#4772)" | stays | Only a real Postgres says which session waits for which (`pg_blocking_pids`), and that a closed connection takes its transaction back. |
