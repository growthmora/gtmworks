file: `settings-part-good.test.mjs`
promise: Whether a Settings part's read is good is one definition (#2997, lib/settings-part-good.mjs), asked by the web process before it keeps a read and by the browser before it shows one: a sign-in read whose sign-ins are unknown or whose profiles are unnamed is never kept over the last good one; a stopped Engine's `noEngine` is a definite answer, kept though its call failed; a sign-in read whose key pool was not read is a whole read of the sign-ins; the keys' quota read alone is good with none out and not with an unread pool; and the route and the Models parts ask that one definition.
promise: A stopped Engine's sign-ins or quota and Models whose choices are unread are good reads that are still asked again; a found read, no choice offered and an unread part are not (#3109).
runtime: 0.1 s
also guarded by: settings-providers-reads.spec.ts (the parts in the running app), components/settings-models-parts.test.tsx (the browser's side)
decision: new
