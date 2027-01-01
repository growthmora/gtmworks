file: `components/install-reach.test.tsx`
promise: One place of a page knows whether the install answers (#5796): one request lost is no cut, two misses in a row or a browser off its network are one, since the first miss, and the install is asked with growing waits, at once when the network returns or the computer wakes, until it answers.
promise: What a page holds open is opened again by one rule: after a growing wait while the install answers, never into a cut, at once when it ends, and never once it is not wanted (#5796).
promise: A computer found awake while its page is out of sight is tried as the page is seen again (#5796).
runtime: —
also guarded by: device-app-offline.spec.ts (the whole, in a page)
also guarded by: components/board-live.test.tsx, components/page-open.test.tsx and components/live-steps.test.tsx (each part that follows it)
decision: new (#5796)
