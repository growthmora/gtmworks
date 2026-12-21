file: `components/sidebar-snooze.test.tsx`
promise: A person snoozes their own Conversation from its menu, sees it under the Snoozed fold and Unsnoozes it; another person's row offers no Snooze (#3909).
runtime: —
also guarded by: conversation-snooze.spec.ts (the same through the whole app, kept on the server)
also guarded by, sidebar.test.mjs (hidden before the time, back and unread after it, back early after a Turn)
decision: new (#3909)
