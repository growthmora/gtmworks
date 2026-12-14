file: `drawn-without-reload.ts`
promise: browser helper: a step is drawn with no reload of the page, no new document asked for, and leaves no one-off redraw mark in the address (#2897, #3035)
promise; a redraw with no answer, or a failed one, is not counted as drawn (#2939).
promise; the Settings dialog the page drew is the one still open after a redraw at the same address, never one mounted anew; a close, or a move to another section or Agent, is not asked to keep it (#3160).
runtime: —
also guarded by: —
decision: helper
decision, new (#3035, moved from settings-apps.spec.ts)
decision, extended (#2939)
decision, extended (#3160)
