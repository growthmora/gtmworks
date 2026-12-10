file: `components/offline.test.tsx`
promise: A fetch from the component tests' browser to an outside host, one made while the file loads, and an outside WebSocket are refused and their hosts reported, and a test that leaves one fails.
promise: (#266)
runtime: 0.1 s
also guarded by: offline.test.mjs (node)
also guarded by, offline.spec.ts (Playwright)
decision: new (#266)
