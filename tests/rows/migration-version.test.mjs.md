file: `migration-version.test.mjs`
promise: A new migration's version is made by `scripts/migration-version.mjs` from its own ticket (ADR 0047, #1629): every migration since the rule began names its ticket in its version and on its first line, none is added before the rule's start, and two migrations added from the same `main` get different versions, each after it, so two pull requests never meet on one version in the merge queue.
runtime: 0.2 s
also guarded by: older-migration-update.mjs (an older version applied on the next update)
decision: new
