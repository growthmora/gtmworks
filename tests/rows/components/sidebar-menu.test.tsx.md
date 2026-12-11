file: `components/sidebar-menu.test.tsx`
promise: The menu lists each Agent once (#1553, answered by #2080 and ADR 0041 items 1 to 3), in English and Arabic at 390 and 1440, with no "Team chats" section: pressing an Agent's face opens its Team chat (/team/<agent>, named "Team chat with {Agent}", and "New messages" while unread, as a dot on the face)
promise, a pen on the face opens a new private Conversation with it (/chat/<agent>), and a Viewer sees no pen.
runtime: —
also guarded by: first-run.spec.ts
also guarded by, fresh-install-journey.spec.ts and agent-details.spec.ts (the menu on the app)
also guarded by; conversation-socket.spec.ts (the tile section and its links on a Conversation)
also guarded by, sidebar-doors.spec.ts (the doors, the pen and the Viewer in the whole app)
also guarded by; frame.spec.ts (Home's section labels stay "Agents", "Work figures", "Latest updates")
decision: new
decision, extended (#2080)
decision, the About a test quotes is the Engine's description, given as the screen reads it (#2317)
