file: `blocking-calls.test.mjs`
promise: A browser spec or a helper it imports starts no synchronous child process (`execFileSync`, `execSync`, `spawnSync`), read with TypeScript's parser, because the fake Engine answers from the Playwright worker's own process and a blocking call leaves it silent for 3 to 6 s a call (#2659)
promise; the lane's database is read and written with `laneRowsAsync` and `laneRunAsync` (`tests/fresh-seed.ts`), and the seed's restore (`tests/seed-restore.ts`) is the one named exception
promise; `tests/blocking-calls.json` holds today's uses and only shrinks: a use a file lacks fails, a line whose use is gone fails, and a pull request that changes a spec still on the list fails until its calls are gone and its line is removed (a local run with no base set is compared with its merge base with `origin/main`, uncommitted edits included, #3537)
runtime: 1.0 s
also guarded by: —
decision: new (#2659)
