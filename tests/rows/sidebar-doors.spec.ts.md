file: `sidebar-doors.spec.ts`
promise: The doors to an Agent (#2080, spec #2076, ADR 0041 items 1 to 3): its face in the sidebar and its row in the Agents list open its Team chat, "Chats" opens the main Agent's, the pen in the Team chat's header and the pen on a face (under the pointer) open a new private Conversation with that Agent, the pen at the top of the sidebar is still a new chat with the main Agent, the sidebar has no Team chat section, "All conversations" and the recent chats list the person's private Conversations only, and a Viewer sees the faces and the Team chat and no pen.
runtime: 60 s
also guarded by: sidebar-menu.test.tsx and team-chat-pen.test.tsx (the faces and the header pen in both languages)
also guarded by, team-chat-team.spec.ts (the new-arrival mark on the face)
decision: new (#2080)

## Cases

| `sidebar-doors.spec.ts` "a face, a row of the Agents list and Chats open the Team chat; the pens open a new private Conversation" | stays | New (#2080): the face, the Agents list row and Chats to /team/<agent>; the header pen, the face pen and the top pen to a private chat; no Team chat section. |
| `sidebar-doors.spec.ts` "All conversations and the recent chats list private Conversations only" | stays | New (#2080): a Team chat message makes no row in the lists; a private Conversation started from the pen is the only one. |
| `sidebar-doors.spec.ts` "a Viewer sees the faces, the Team chat and no pen anywhere" | stays | New (#2080): the Viewer's face opens the Team chat, which has no pen, and the sidebar has none. |
