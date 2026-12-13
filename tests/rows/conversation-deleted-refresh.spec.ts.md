file: `conversation-deleted-refresh.spec.ts`
promise: A Conversation deleted with its Agent while its page is open draws Page not found on the sidebar poll's refresh, and Next's own fallback raises no uncaught error in the page and sends no client error (#3028, from PR #2991).
runtime: 20 s
also guarded by: components/client-errors.test.tsx (the reporter marks Next's HTTP fallback handled and sends nothing)
decision: new (#3028)

## Cases

| `conversation-deleted-refresh.spec.ts` "a Conversation deleted with its Agent while open draws Page not found on the next refresh, with no client error" | stays | New (#3028): the Conversation and its Agent are deleted while the page is open; the sidebar's poll refreshes onto it, Page not found is drawn, and no `pageerror` or `/api/client-errors` post follows (failed 2 of 4 and 2 of 3 replays before the fix, 6 of 6 green after). |
