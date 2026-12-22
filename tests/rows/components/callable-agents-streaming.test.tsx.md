file: `components/callable-agents-streaming.test.tsx`
promise: The provider of the Agents a composer calls (`app/conversation-composer.tsx`), above every Company page, hands down the same value through the page's hydration and an Agent's rename, so a Suspense boundary whose content the server is still streaming in, as the Activity log's filters and rows are, waits for its streamed content and is never drawn again in the browser beside it; and with no rename saved, or every one let go, a reader of the renames hydrates in one draw (#4025)
runtime: 1 s
also guarded by: `settings-routines.spec.ts` (the Activity log's line found once, no id twice on the page), `message-box.test.tsx` (a rename shows in the "@" list at once)
decision: new (#4025)
