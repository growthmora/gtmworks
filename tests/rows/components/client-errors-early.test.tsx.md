file: `components/client-errors-early.test.tsx`
promise: An error thrown before the reporter's module runs is kept by the page's inline script (`lib/early-errors.ts`) and sent to `/api/client-errors` once the reporter loads; from then on the reporter's own listener sends, and the inline one keeps nothing more.
promise: (#2886: Turbopack runs a module only when hydration asks for it, so on a slow CPU the reporter's listener comes long after the page loaded; `app.spec.ts` "an error thrown right after load on a slow CPU" is the app-level check)
runtime: 0.1 s
also guarded by: app.spec.ts (the slow-CPU report through the whole app)
decision: new
