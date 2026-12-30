file: `carried-boards.spec.ts`
promise: A board open beside a chat, of each of the three kinds, is in the message by its kind, id and name and nothing of what is on it, and with none beside or the chip off the message is the person's words alone (#5173).
promise: A Task and a node dropped onto the message box, from either side, go into the message and change nothing on the board; Escape and a drop elsewhere change nothing at all (#5173).
promise: A message that waits its turn carries the board it was sent beside (#5173).
promise: The box shows the board for `/goal` with words and `/blueprint` with a name, and not for `/goal pause` or a bare `/blueprint` (#5585).
promise: A Plan board the Agent is not on, and in a Team chat a private whiteboard, are named to nobody (#5173).
runtime: 2 min
also guarded by: carried-boards.test.mjs (how it travels), carried-check.test.mjs (what may be named), components/carried-boards.test.tsx (the chips)
decision: new (#5173)

## Cases

| `carried-boards.spec.ts` "each kind of board beside a private chat is seen by its name, the message carries its kind and id, and nobody reads the line it travels in" | stays | New (#5173): the Engine's session, the Plan board and the page together. |
| `carried-boards.spec.ts` "the chip taken off is off for that chat and that board until the + menu puts it back, and the message then says nothing of it" | stays | New (#5173): a reload and four pairs of pages. |
| `carried-boards.spec.ts` "a node dropped onto the box goes into the message and stays where it was on the board; Escape and a drop elsewhere change nothing; two of the same words are told apart" | stays | New (#5173): the browser's own drag from a canvas in a frame. |
| `carried-boards.spec.ts` "a Task dropped onto the box moves in no column and no order, five at the most, and its menu and the Task window add it by keyboard" | stays | New (#5173): the same from the Kanban board. |
| `carried-boards.spec.ts` "with the sides changed, the board in the window and the chat in the frame, a node is dropped and added the same, and a press on its sent chip finds it" | stays | New (#5173): a drag of the window over the frame. |
| `carried-boards.spec.ts` "a message that waits its turn carries the board it was sent beside, whichever took its place since" | stays | New (#5173): the queue and two boards. |
| `carried-boards.spec.ts` "a Plan board the Agent is not on is never "seen": who may add it there does from the chip, by the board's own way, and one taken off loses it by the next message" | stays | New (#5173): the Plan board's own members. |
| `carried-boards.spec.ts` "in a Team chat a board is named only when everyone there may see it: a private whiteboard has no chip, a shared one has" | stays | New (#5173): the database's readers of the chat. |
| `carried-boards.spec.ts` "on a phone no board is beside a chat, so nothing is said of one" | stays | New (#5173). |
