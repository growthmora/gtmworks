file: `lane-db.mjs`
promise: browser helper: the lane's database through one pool of connections per worker, answering as `psql -At` printed, behind `laneRowsAsync` and `laneRunAsync` (#3655)
runtime: —
also guarded by: lane-db.spec.ts
decision: helper
decision, new (#3655)
