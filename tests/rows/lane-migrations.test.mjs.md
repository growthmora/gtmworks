file: `lane-migrations.test.mjs`
promise: A local browser run stops before its first spec, and before the build, when a lane's database lacks a migration of the tree (the verify files left out), naming each missing version and `LANE=<n> scripts/local-db.sh`; a database that cannot be read stops it with the same command, and one with every migration lets it start (#3459).
promise: A CI run, which builds a fresh database each time, skips it.
promise: It runs the real `scripts/lane-migrations.mjs` against a stand-in `docker` whose psql prints the recorded versions.
runtime: 0.3 s
also guarded by: —
decision: new (#3459)
