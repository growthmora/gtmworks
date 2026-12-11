file: `testing-flaky.test.mjs`
promise: Each flaky-test row is one file in `docs/testing/flaky/`, named after the row's first issue, so two pull requests that add different rows never edit one shared table (#2095): every file is exactly one row with the doc's columns, `docs/testing.md` keeps the header and points at the print command, and two branches that each add a row merge with no conflict.
runtime: —
also guarded by: —
decision: new
