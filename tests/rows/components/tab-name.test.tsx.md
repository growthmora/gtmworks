file: `components/tab-name.test.tsx`
promise: A browser tab names its page, then gtmworks, with the unread count in front: a page by its title, its last crumb or what it asks to be called; an open Task over its board, which comes back when the window is closed; a chat by its row's title, as its head and its Rename dialog are, so a rename made anywhere shows at once; Inbox by what its head says; the Plan board by the board it shows and the card open on it (#5418).
runtime: 3 s
also guarded by: sidebar-view.spec.ts (a chat and a part of Settings in the real app)
decision: new (#5418)
