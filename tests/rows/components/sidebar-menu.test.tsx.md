file: `components/sidebar-menu.test.tsx`
promise: The menu lists each Agent once (#2080, ADR 0041 items 1 to 3), in English and Arabic at 390 and 1440, with no "Team chats" section: pressing an Agent's face opens its Team chat (/team/<agent>, named "Team chat with {Agent}"), a pen on the face opens a new private Conversation with it (/chat/<agent>), a Viewer sees no pen, and a Team chat with news marks the face and says "New messages" in the tile's name.
runtime: 3 s
also guarded by: team-chat-team.spec.ts (the mark moves to the face and goes when the chat is opened)
also guarded by: fresh-install-journey.spec.ts and agent-details.spec.ts (the menu on the app)
also guarded by; conversation-socket.spec.ts (the tiles and their links on a Conversation)
also guarded by, sidebar-doors.spec.ts (the doors, the pen and the Viewer in the whole app)
decision: new (#1553, replaced by #2080)
