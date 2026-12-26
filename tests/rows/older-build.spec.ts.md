file: `older-build.spec.ts`
promise: A tab of an older build marks its open chat read with no notice; a press the running build refuses says gtmworks was updated and offers Reload, and after it the same press works and what was typed is still there (#5250).
runtime: 10 s
also guarded by: components/failure-notice.test.tsx (each answer's words), conversation-read-route.test.mjs (whose Conversations are marked)
decision: new (#5250)

## Cases
| `older-build.spec.ts` "a tab of an older build reads its chat with no notice, says gtmworks was updated when a press is refused, and works once reloaded" | stays | Next's own answer to an action it does not know, the reload and the kept draft meet only in a browser against a real server. |
