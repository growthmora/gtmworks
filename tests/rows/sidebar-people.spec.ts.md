file: `sidebar-people.spec.ts`
promise: An Administrator chooses Everyone and Group by Person in the Conversations panel, sees a Member's Conversation under the Member with their photo, and reloads to the same arrangement (#3904).
runtime: 1 min
also guarded by: sidebar.test.mjs (People and Group by Person arrangement, Pinned on top)
also guarded by; sidebar-view-route.test.mjs (the stored view, and the read by a non-Administrator)
also guarded by; components/sidebar-people.test.tsx (the menu choices and a non-Administrator's list)
decision: new (#3904)

## Cases

| `sidebar-people.spec.ts` "an Administrator chooses Everyone and Group by Person, sees the Member's Conversation under the Member, and reloads to the same" | stays | New (#3904): the Member writes a Conversation, the Administrator chooses Everyone and By person, sees it under the Member with their photo, the reader first, no unread mark or count of the Member's, and the same after a reload. |
