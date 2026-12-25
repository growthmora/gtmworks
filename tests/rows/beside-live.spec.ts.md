file: `beside-live.spec.ts`
promise: Two pages beside each other are both live: an answer comes word by word in one while the other is worked in, and an Agent's change to a board shows there (#5172).
promise: A key acts in the side in use only, whichever page is in the frame (#5172).
promise: Opening, swapping, sharing and closing lose no words, stop no Agent and lose nothing a board was saving, a write still on its way as its side closes included (#5172).
promise: A reload brings back both pages, their sides and share, a copied link opens its one page, and Back and Forward undo a change in the side it was made in (#5172).
runtime: 50 s
also guarded by: board-tabs.spec.ts (a Plan board left by its tab while it saves)
decision: new (#5172)

## Cases

| `beside-live.spec.ts` "an answer is written word by word in one side while the board in the other is worked in, and what the Agent changes there shows without a reload" | stays | New (#5172): two live pages, the Engine's stream and the board's socket at once. |
| `beside-live.spec.ts` "a key acts in the side in use alone: Space, Delete, Ctrl+Z, / and the microphone's, with a whiteboard beside a chat, whichever is the open page" | stays | New (#5172): real keys between a window and a frame. |
| `beside-live.spec.ts` "opening, swapping, sharing and closing lose no word, stop no Agent and lose nothing a board was saving" | stays | New (#5172): a request ends with the window that made it, so the frame has to wait for it. |
| `beside-live.spec.ts` "a reload brings both back with their sides and share, a copied link opens its one page, and Back and Forward undo a change in the side it was made in" | stays | New (#5172): the browser's one history over two pages. |
