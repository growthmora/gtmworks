file: `sidebar-room.spec.ts`
promise: On a computer the side panel is 300 px from a 1280 px window up and 248 below, the Agent's details take 264 to 320 px, the chat keeps its 720 px column at 1440, and 7 Conversation rows are whole at 1440 x 900 and 5 at 1366 x 768 with 5 Agents (#4436).
promise: Its edge drags it to 420 at most, the width stays after a reload with no jump, and a double-click gives it back (#4436).
promise: A phone's menu opens on two whole Conversation rows, three on a tall phone, with the Agents as one line of faces that swipes and Leave a note beside Settings, and nothing runs off sideways at 390, 360 and 320 px (#4436).
promise: The phone's names, each with its pen, are kept after a reload (#4436).
promise: The panel passes the layout walk at 390, 900, 1366, 1440 and 1920 px, with 5 and with 18 Agents and long Arabic and English names (#4436).
runtime: 2 min
also guarded by: components/panel-edge.test.tsx (the edge's keys, ends and cookie)
also guarded by; components/sidebar-menu.test.tsx (the Agent's line, the number more, the fold)
also guarded by; sidebar.test.mjs (which Agents show, and the kept choice)
decision: new (#4436)

## Cases

| `sidebar-room.spec.ts` "on a computer the panel is 300 px from 1280 up and 248 below, the chat keeps its 720 px column, and seven rows are whole at rest" | stays | New (#4436): The panel, the details, the composer and the whole rows measured at five windows; an Agent's 28 px line and its pen under the pointer; Projects' head alone. |
| `sidebar-room.spec.ts` "the edge drags the panel, the width stays after a reload with no jump, and a double-click gives it back" | stays | New (#4436): A real drag past the end and back to 360; every width the panel has while the page loads again is 360; an arrow key, then the double-click and a reload at 300. |
| `sidebar-room.spec.ts` "on a phone › the menu opens on the Conversations: faces that swipe, Leave a note beside Settings, and two rows whole, three on a tall one" | stays | New (#4436): Five phone sizes, each drawer's width, whole rows and no sideways overflow; the two 44 px buttons; the faces swiped to the last; the names with their pens after a reload. |
| `sidebar-room.spec.ts` "the panel's walk with 5 Agents at 390" | stays | New (#4436): The names and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 5 Agents at 900" | stays | New (#4436): The names and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 5 Agents at 1366" | stays | New (#4436): The names and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 5 Agents at 1440" | stays | New (#4436): The names and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 5 Agents at 1920" | stays | New (#4436): The names and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 18 Agents at 390" | stays | New (#4436): The names, every name and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 18 Agents at 900" | stays | New (#4436): The names, every name and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 18 Agents at 1366" | stays | New (#4436): The names, every name and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 18 Agents at 1440" | stays | New (#4436): The names, every name and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
| `sidebar-room.spec.ts` "the panel's walk with 18 Agents at 1920" | stays | New (#4436): The names, every name and the faces, scrolled both ways, with no overlap, nothing cut off, no words cut short, no small target on a phone, no sideways overflow and no console error. |
