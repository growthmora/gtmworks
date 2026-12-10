file: `ci-fast.test.mjs`
promise: `./ci.sh fast` runs its steps at the same time; a failing step is red while the others finish green, its output is shown whole and stays open on GitHub with an error on the run; a skipped step does not run; each step writes its log to `ci-ledger/<job>` while it runs; a red step's output is printed last; typecheck reads none of the sandbox files the tests write; the steps are the static checks, the node tests and the component tests in one run.
promise: (#258)
runtime: 1 s
also guarded by: —
decision: new (#258)
