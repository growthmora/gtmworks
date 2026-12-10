file: `ci-budgets.test.mjs`
promise: The real workflow's time limits (#410, #1558): no job of the full check — `changes`, `fast`, `image`, `database`, `integration`, `chat-open`, `cloud-verify`, `install`, `check`, and the edit-alone job `edit-code-result` (#2443) — has a time limit of its own, on the job or on a step, so a slow job is never cancelled; the test fails when one is added, and `check` needs only jobs of the full check.
promise: The jobs outside it (`supabase-images`, `budgets`, `flaky-record`, `install-measure`) keep their own limits, and the test names each.
promise: The Supabase images cache job is no part of the full check (#411): it never fails a run, `check` does not wait for it, and its own limit leaves a cache-key change time to pull and save every image.
promise: CI is described in one place (#1222): no document that describes it (`docs/testing.md`, `docs/agents/checks.md`, `docs/agents/cloud-verify.md`, `AGENTS.md`) keeps a table of limits, names a job's limit or the shard count the workflow's matrix sets (the full-check array inside the integration matrix's expression, #2364)
promise, and the workflow's header, the checks document and the cloud-verify document point at `docs/testing.md`, "What runs when".
promise: (#410, #411, #421, #755, #1221, #1222, #1558, #2364)
runtime: 0.1 s
also guarded by: —
decision: new (#410)
decision, extended (#755, #1222)
decision, its rule replaced (#1558)
