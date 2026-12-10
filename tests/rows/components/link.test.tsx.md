file: `components/link.test.tsx`
promise: A link prepares its whole page when focused or pointed at, and never the page already shown, whatever the order of its address's parameters or its fragment: an Agent's Settings page focuses its own tab as it opens, and drew itself twice on the server for every open.
promise: (#1565)
runtime: 1 s
also guarded by: settings-engine-wait.spec.ts (an Agent's page's first byte on the whole app)
decision: new
