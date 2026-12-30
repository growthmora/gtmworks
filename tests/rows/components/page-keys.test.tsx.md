file: `components/page-keys.test.tsx`
promise: on a page just opened, by a press on its link or from nowhere, the browser's own keys (PageDown, PageUp, Space, Home, End, the arrows) scroll it at the first press and Tab goes to the first thing on it; a page loaded from its address, Shift+Tab, a side panel's row opened by its key, a field, a dialog, a list that scrolls by itself and a button pressed keep their own keys; PageUp and PageDown in a message box turn the chat, the cursor staying, and move in words longer than the box (#5373).
runtime: 3 s
also guarded by: `page-places.spec.ts` (the running app's own pages and router)
decision: new (#5373)
