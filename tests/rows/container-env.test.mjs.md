file: `container-env.test.mjs`
promise: The web and worker containers get only the install values they read, never the database password, pgsodium key or JWT secret; the Plan board Add-on gets its gate key and its own database role's address, which neither the web nor the worker container gets (#1368).
runtime: 0.3 s
also guarded by: install job
decision: keep
