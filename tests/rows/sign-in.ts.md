file: `sign-in.ts`
promise: browser helper: sign in and read emailed links
promise, a press on Sign in waits for the form's own handler, so a page that loaded before React hydrated it is never submitted by the browser itself (#2438)
runtime: —
also guarded by: —
decision: helper
decision, kept
decision, extended (#2438)
