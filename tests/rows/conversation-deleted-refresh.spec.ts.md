file: `conversation-deleted-refresh.spec.ts`
promise: A Conversation deleted with its Agent while its page is open draws Page not found on the sidebar poll's refresh, and Next's own fallback raises no uncaught error in the page and sends no client error (#3028, from PR #2991).
promise: An Agent removed while a chat page is being drawn draws Page not found on its own chat, and another Agent's chat draws without it, never the error page (#5232).
runtime: 25 s
also guarded by: components/client-errors.test.tsx (the reporter marks Next's HTTP fallback handled and sends nothing), empty-chat.test.mjs (an Agent with no audience row is gone)
decision: new (#3028); extended (#5232)

## Cases

| `conversation-deleted-refresh.spec.ts` "a Conversation deleted with its Agent while open draws Page not found on the next refresh, with no client error" | stays | New (#3028): the Conversation and its Agent are deleted while the page is open; the sidebar's poll refreshes onto it, Page not found is drawn, and no `pageerror` or `/api/client-errors` post follows (failed 2 of 4 and 2 of 3 replays before the fix, 6 of 6 green after). |
| `conversation-deleted-refresh.spec.ts` "an Agent removed while a chat page is being drawn: its own chat draws Page not found, another Agent's chat draws without it" | stays | New (#5232): `agent_audience` answers no row for an Agent the page has just listed, as when its removal lands between the page's two reads; the page fell to the error page with React's #441 (`agentAudienceUnread`). Only the whole page draws Page not found for it, and the picker of an Agent already written to reads every other Agent. |
