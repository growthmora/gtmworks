file: `ci-report-upload.test.mjs`
promise: Every Playwright HTML report the workflows upload (smoke, budgets, integration, specs, flaky-repeat, chat-open and the disorder runs) goes through `.github/actions/upload-playwright-report`, which recovers a reset at the upload and deletes, replaces or retries nothing else (#3211)
promise; its steps are walked against an artifact store with injected faults: a normal upload is one call; a reset before the store commits is recovered by a second upload, and one after it committed keeps that copy, read back as this attempt's, with the tests run once; a copy that is not this attempt's is left and fails the job; a store that stays down fails the job after two uploads; failed tests stay red and a cancelled run stays cancelled (#3211)
promise; `scripts/ci-report-stored.sh`, run on real folders, passes only a stored copy holding this attempt's report file for file, and fails with an error line for no copy, another attempt's, a partial one, the same bytes under other paths, or a report that is gone (#3211).
runtime: 0.2 s
also guarded by: `public-tree.test.mjs` (the shard's report path), `ci-integration.test.mjs` (each shard's uploads under its own name)
decision: new
