file: `ci-report-upload.test.mjs`
promise: The real workflow's Playwright HTML report uploads (smoke, budgets, integration, specs, flaky-repeat, chat-open) recover a reset at the upload (#3211): the first upload may fail without failing the job, a second one from the same files replaces whatever copy the first left, and its failure is the job's.
promise: Walked against an artifact store with injected faults: a normal upload is one call; a reset before or after the store commits is recovered with the tests run once and one current report; a copy from before this attempt is replaced, never counted; a store that stays down fails the job after two calls; failed tests stay red and a cancelled run stays cancelled.
runtime: 0.1 s
also guarded by: `public-tree.test.mjs` (the shard's report path), `ci-integration.test.mjs` (each shard's uploads under its own name)
decision: keep
