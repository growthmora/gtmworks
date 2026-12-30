file: `page-places.spec.ts`
promise: Settings, an Agent's page and All conversations, with the rows Show more added, come back by Back and Forward as far down as they were left by the side panel, and a link opens a page at its top (#5363).
runtime: 15 s
also guarded by: `components/page-place.test.tsx` (content that arrives late, and a person who acts meanwhile), `components/conversation-filter-sort.test.tsx` (what the list keeps)
decision: new (#5363)

## Cases

| `page-places.spec.ts` "Settings, an Agent's page and All conversations come back where they were left, and a link opens them at their top" | stays | New (#5363): each page scrolls in a box of its own, drawn by the router from the history entry; both meet only in the running app. |
