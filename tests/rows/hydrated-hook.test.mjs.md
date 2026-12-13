file: `hydrated-hook.test.mjs`
promise: Whether the page has hydrated is one hook, `useHydrated()` in `lib/hydrated.ts`, and a store that reads another value only the browser knows uses the no-op subscribe it exports; a file under `app/`, `lib/`, `components/` or `addons/` that writes its own no-op subscribe or `useSyncExternalStore(…, ()=>true, ()=>false)` fails, naming it (#2992, was #2935).
runtime: 0.1 s
also guarded by: components/hydrated.test.tsx (what the hook answers)
decision: new (#2992)
