file: `components/numbers-tiles.test.tsx`
promise: The first layout of Numbers is the page as it was before #4202; a tile is taken off, put back and moved by keyboard, by dragging its row and by a tap on a phone, and Reset tiles brings the first layout back (#4202).
promise: A tile off the page leaves no hole and its app is not asked for charts or campaigns nobody sees; another person's change made meanwhile is drawn and said, a change that was not kept goes back and says so, and a page the browser kept from before a change is drawn with it (#4202).
promise: A change still on its way when the period changes is drawn on the new page, and a later one waits for it; another person who signs in is drawn none of it (#4202).
runtime: 5 s
also guarded by: numbers-tiles.test.mjs (the route), numbers-board.spec.ts (the whole app)
decision: new (#4202)
