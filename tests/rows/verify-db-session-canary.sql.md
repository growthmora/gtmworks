file: `verify-db-session-canary.sql`
promise: data: a verify file whose one statement fails; `ci.sh database` runs it through the real psql session, which must fail it with its error (#259)
runtime: —
also guarded by: —
decision: data
decision, new (#259)
