file: `conversation-inbox.spec.ts`
promise: The Conversations panel groups by status (Waiting on you, Working, Unread, Everything else, with Pinned on top), a row moves group on the panel's next read when a Turn begins or a question arrives, and Done is a named button reached by the keyboard and in the row's ⋯ and right-click menu that archives with its confirmation of what stops and Undo (#3905).
runtime: 1 min
also guarded by: sidebar.test.mjs (the status order and its mix with Pinned and the filters)
also guarded by, components/sidebar-status.test.tsx (the menu choice, group order and Done)
decision: new (#3905)

## Cases

| `conversation-inbox.spec.ts` "A person groups the Conversations panel by status, Done archives a row with its confirmation and Undo, and a Turn moves its row on the next read" | stays | New (#3905): Group by status puts Pinned, Unread and Everything else in order; Done shows under hover and focus, is reached by Tab, and is in both row menus; keyboard Done archives with Undo; a Turn moves its row to Working then Waiting on you on the next read; Done on the waiting Turn asks first, stops the Turn, archives, and Undo restores it. |
