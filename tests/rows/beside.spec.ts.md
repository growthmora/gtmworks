file: `beside.spec.ts`
promise: A chat, a Team chat, a Kanban board, a Plan board and a whiteboard each open beside each other kind, by dragging a row or a tab, by the menu and by Alt+Enter (#5172).
promise: The half a page would take is marked and says what will happen over a board, a canvas and a page an Agent made, which keep the pointer; Escape and a drop on the strip change nothing (#5172).
promise: Two pages at the most: a third takes the place of the side it is dropped on, a board pressed takes the board's place and a chat the chat's, and a page on screen is gone to (#5172).
promise: Every drag inside a page is as it was, and a chat dropped on a message box is linked in the message (#5172).
runtime: 1.4 min
also guarded by: beside.test.mjs (the rules), components/chat-tabs.test.tsx and components/linked-chat-row.test.tsx (the tab and the row)
decision: new (#5172)

## Cases

| `beside.spec.ts` "each kind of board and of chat opens beside each other kind, by its row and its tab" | stays | New (#5172): the browser's own drag over five real pages, two of them in frames. |
| `beside.spec.ts` "each kind of board and of chat opens beside each other kind, by its menu and its key" | stays | New (#5172): the same twenty pairs without a drag. |
| `beside.spec.ts` "the marked half follows the pointer over the Plan board, a page an Agent made and a whiteboard, and Escape or a drop on the strip changes nothing" | stays | New (#5172): a frame and a canvas take the pointer from the page around them. |
| `beside.spec.ts` "two pages at the most: a third takes the place of the side it is dropped on, whose page keeps its tab, and one already open changes sides" | stays | New (#5172): the router, the frame and the strip together. |
| `beside.spec.ts` "a board pressed while a message is being written takes the board's place and the chat stays with its words; a chat takes the chat's; a page on screen is gone to" | stays | New (#5172): the words are in a page that must not be drawn again. |
| `beside.spec.ts` "dragging inside a page is as it was: a Task, a Plan card, a whiteboard's node, a tab along the strip and a chat onto the message box" | stays | New (#5172): five drags of five pages beside the new one. |
