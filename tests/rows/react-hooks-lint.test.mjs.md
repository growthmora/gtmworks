file: `react-hooks-lint.test.mjs`
promise: Every rule of the installed react-hooks plugin fails `npm run lint`, so a hook with a missing dependency, a render that sets state or a callback that changes every render is refused in seconds, not found as a flaky test (#2750).
promise: A rule switched off by a comment in the code is held by lib/react-hooks-baseline.json, which the code may not outgrow and which loses a line when its comment goes, so it only shrinks (#2750).
promise: A baseline count above the one `main` holds fails, where the checkout holds `main` (#2750).
runtime: 1.3 s
also guarded by: —
decision: new
