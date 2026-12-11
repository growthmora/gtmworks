file: `react-hooks-lint.test.mjs`
promise: Every rule of the installed react-hooks plugin fails `npm run lint` (a hook with a missing dependency, a render that sets state or a callback that changes every render is refused in seconds, not found as a flaky test), and a rule switched off in the code is held by tests/react-hooks-baseline.json, which grows by nothing and loses a line when its comment goes (#2750).
runtime: 1.3 s
also guarded by: —
decision: new
