file: `plan-board-views.test.mjs`
promise: A board's Timeline and Dashboard as the page reckons them and the store keeps them (#1388, spec #1365 stories 71 and 72): a Timeline window is whole units of its scale (days, weeks from the person's first weekday, months, quarters, years) from the unit before the day it is anchored on, and Previous and Next move it by one unit of its scale; cards are grouped by list, member (with No members)
promise, label (with No labels) or not at all, each a bar from its start's day to its due's (one day for a card with one date) in lanes where bars never overlap, cut where the window cuts it, separators and mirrors left out, the cards with no date counted per group; a bar dragged moves both dates by whole days, an end dragged moves that date alone, never past the other, at its time of day, and an end a card has no date for gives it one; a Dashboard starts with its four tiles, which count the board's cards per list, per due state (complete, due soon, due later, overdue, none)
promise, per member with Unassigned and per each of the board's labels; a tile write says what it counts and its chart, and anything else is refused.
runtime: 0.2 s
also guarded by: plan-board-views.spec.ts (the same views through the gate and in the browser)
decision: new (#1388)
