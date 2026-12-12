file: `fake-github.mjs`
promise: helper: a stand-in `gh` that keeps issues, comments and labels in one locked JSON file, answering `gh api` with `--paginate` and `--jq` as GitHub and gh do, so the flaky-test tooling's node tests open, list, comment and close as on GitHub and two scripts run at once see each other's writes (#2902).
runtime: —
also guarded by: `flaky-record.test.mjs`, `flaky-move.test.mjs`
decision: helper
decision, new (#2902)
