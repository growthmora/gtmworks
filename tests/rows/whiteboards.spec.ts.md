file: `whiteboards.spec.ts`
promise: Whiteboards whole in the browser (#5050, ADR 0091): a person makes a board, builds three levels by keyboard, drags a branch, takes it back, reloads, shares it, and a second person sees each change within two seconds with no whole read; two people at once, offline, out of sight and private again; the list's rename, duplicate, search, archive with Undo, restore and delete; a Viewer reads only; a phone; and the canvas loaded by an open whiteboard alone.
runtime: 1 min
also guarded by: components/whiteboard-map.test.tsx (each key and button), whiteboards.sql (every refusal)
decision: new (#5050)

## Cases

| `whiteboards.spec.ts` "a board is made, three levels are built by keyboard, a branch is dragged, undone, kept across a reload, shared, and a second person sees a change arrive" | stays | Two people, the database, the socket and the canvas together: a drag measured on the screen, the reload, sharing, a change arriving within two seconds, both words kept, a page out of sight, one offline, and the board gone once it is private again. |
| `whiteboards.spec.ts` "a board is renamed, duplicated, found, archived with Undo, restored, and deleted for good only once archived, after asking" | stays | The list through its routes: the row's menu, Arabic search, Undo, and the question before a delete the database allows only once archived. |
| `whiteboards.spec.ts` "a Viewer reads a shared board and changes nothing, and every Member has the tab" | stays | The Work tab for a Member, and a Viewer's page and its refused request. |
| `whiteboards.spec.ts` "on a phone a map is read, moved by touch, and built from buttons a finger wide" | stays | At 390 x 844 with touch: every button measured, the map moved by a finger and a node by one, no page wider than the screen. |
| `whiteboards.spec.ts` "the words of a filled map and of the list keep 4.5:1 on every colour, at 1440, 900 and 390" | stays | Each of the eight colours with the words on it and beside it, read from the styles the browser draws with. |
| `whiteboards.spec.ts` "the canvas is loaded by an open whiteboard and by no other page" | stays | The scripts Chats, Kanban, Plan and the list load, read for the canvas library. |
