file: `whiteboards-levels.spec.ts`
promise: The levels of a whiteboard's nodes in the browser with the database (#5239): long Arabic and English cards at three widths, with a light and a dark browser, a level set from the bar and undone in the database, the map zoomed past where a summary is read with every node where it was, the picture of the board, and a Viewer refused by the server.
runtime: 1 min
also guarded by: components/whiteboard-levels.test.tsx (the menu, the panel, several at once, what is missing), whiteboard-levels.test.mjs (what a level says)
decision: new (#5239)

## Cases

| `whiteboards-levels.spec.ts` "at ${width} long Arabic and English stand in their cards, light or dark, and a level is set from the bar and undone" | stays | At 1440, 900 and 390: the cards measured as the browser lays them out, a finger, and the database. |
| `whiteboards-levels.spec.ts` "zoomed out past where a summary is read and back, no node moves, and a picture of the board shows the cards" | stays | The browser's own zoom, every node's place before and after, and the PNG it downloads. |
| `whiteboards-levels.spec.ts` "a Viewer reads the level, the summary and what is missing, is given nothing that changes them, and is refused by the server" | stays | The Role read by the server. |
