file: `plan-board-calendar-drag-redrawn.test.mjs`
promise: On the Plan board's Calendar, a card, or the cards of one piece, pressed just before the board is drawn again is dragged to another day and saved there (#5771)
promise: a press whose entry is no longer shown drags nothing (#5771)
runtime: 0.5 s
also guarded by: plan-board-views.spec.ts (a card dragged to another day in the browser, with nothing drawn between the press and the drag)
decision: new (#5771)
