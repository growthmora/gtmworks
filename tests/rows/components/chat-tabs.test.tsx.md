file: `components/chat-tabs.test.tsx`
promise: Each chat opened on a computer is a tab, once, with the open one marked; a page with no tab of its own marks none and loses none, and a phone has no strip (#5035).
promise: The keys work by their place on the keyboard, Arabic included, from the message box, which gets no letter of them, and are Command and Control on a Mac (#5035).
promise: The tab's menu closes it, the others, those to the right and all, and reopens, and a right-click opens the ⋯ menu's own items, for a Viewer too; the closing key on a chat with no tab does nothing; Alt and an arrow move a tab, keep the focus on it and say its new place (#5035).
promise: A tab wears the list's marks for working, waiting and finished, and opening it clears the unread one; a renamed chat is renamed on it, and one archived, deleted or hidden loses it with no error (#5035).
promise: The tabs are one person's in one Company, and two windows change one list without wiping each other's, a chat restored in one of them included; a browser that refuses to store keeps them for the visit (#5035).
promise: A board left by a full load before the server says it is theirs has its tab once the next page is told (#5765).
runtime: 3 s
also guarded by: chat-tabs.test.mjs (the list and its changes)
also guarded by, chat-tabs.spec.ts (the whole app)
decision: new (#5035)
