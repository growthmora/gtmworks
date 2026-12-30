file: `plan-board-pieces.test.mjs`
promise: Cards said to be one piece on several channels are one entry of the Calendar while due at the same minute, two when due at two, and cards of one title that nobody joined stay apart (#5556)
promise, a card of a piece is named by the channels it was submitted for, or by its number and name.
runtime: 0.1 s
also guarded by: plan-board-focus.spec.ts (the entry drawn on the Calendar, in the person's own time zone, and dragged)
decision: new (#5556)
