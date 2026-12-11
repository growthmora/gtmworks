file: `components/sidebar-menu.test.tsx`
promise: The menu says which chat each of its two lists opens (#1553): the tile section is headed "Private chats" and the next "Team chats · shared", in English and Arabic at 390 and 1440; a screen reader hears "Private chat with {Agent}" on a tile and "Team chat with {Agent}, shared with the team" on a row (and "New messages" while unread)
promise, each still linking to /chat/<agent> and /team/<agent>.
runtime: —
also guarded by: first-run.spec.ts
also guarded by, fresh-install-journey.spec.ts and agent-details.spec.ts (the menu on the app)
also guarded by; conversation-socket.spec.ts (the tile section and its links on a Conversation)
also guarded by; frame.spec.ts (Home's section labels stay "Agents", "Work figures", "Latest updates")
decision: new
decision, the About a test quotes is the Engine's description, given as the screen reads it (#2317)
