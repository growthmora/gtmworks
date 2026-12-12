file: `fake-github-issues.mjs`
promise: node helper: a stand-in `gh` over a map of issues that answers the REST calls `scripts/finding.mjs` makes, fails any other call and any GraphQL, and records each call with its stdin (#2903)
runtime: —
also guarded by: `finding.test.mjs`, `disorder.test.mjs`
decision: helper
decision, new (#2903)
