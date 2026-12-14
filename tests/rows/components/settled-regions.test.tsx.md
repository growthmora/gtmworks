file: `components/settled-regions.test.tsx`
promise: A region that reads holds `aria-busy="true"` while a read it owns is open and `false` once its answer is drawn (#2752, spec #2749): the Conversation's transcript (the first read, and the read a returning tab asks), the sidebar's recent chats (while its poll is out), and an Agent's page (while any of its parts reads); the Connect apps list's own is in `components/apps-sheet.test.tsx`
promise, and `settled` (`tests/settled.ts`) waits for it, fails naming the region that never settles or never says it reads, and returns at once for one already settled.
promise, and `settled` follows a Playwright locator to the region that replaced the stand-in it first found (#3232).
runtime: 2 s
also guarded by: components/apps-sheet.test.tsx (Settings › Apps)
decision: new (#2752)
decision, extended (#3232)
