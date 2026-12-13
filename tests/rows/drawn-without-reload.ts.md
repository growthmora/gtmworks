file: `drawn-without-reload.ts`
promise: browser helper: a step is drawn with no reload of the page, no new document asked for, and leaves no one-off redraw mark in the address (#2897, #3035)
promise; a redraw with no answer, or a failed one, is not counted as drawn (#2939).
runtime: —
also guarded by: —
decision: helper
decision, new (#3035, moved from settings-apps.spec.ts)
decision, extended (#2939)
