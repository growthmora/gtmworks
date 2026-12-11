file: `session-reaches-server.test.mjs`
promise: After sign-in the next page waits until the server sees the session, asking again after a signed-out or failed answer, and opens after the last try if it never does (#2438).
runtime: 0.1 s
also guarded by: kanban-waiting.spec.ts (three people signing in at once)
decision: new
