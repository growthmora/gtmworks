file: `install-auth-pool.test.mjs`
promise: The install's auth server keeps a pool of database connections and keeps every one of them idle for the next check of who is signed in, so a check opens no new database session (#3755).
runtime: 0.1 s
also guarded by: `./ci.sh install pair-handoff`
decision: new
