file: `components/hydrated.test.tsx`
promise: `useHydrated()` is false on the server and in the browser's hydrating draw, so the hydrated copy matches the server's with no mismatch, then true; a part first drawn in the browser is hydrated from its first draw (#2992); `readStore` notifies each subscriber once and none after it leaves (#3967).
runtime: 0.3 s
also guarded by: hydrated-hook.test.mjs (no copy of the hook), app-sign-in.test.tsx, member-note.test.tsx, settings-lazy.test.tsx (the screens that wait for it)
decision: new (#2992)
