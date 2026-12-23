file: `plan-board-calendar-days.test.mjs`
promise: On the Calendar view, a Plan card moved to another day starts as many days on as it is due (#4173)
promise, the board's page in node, its clock Cairo's: a card moved a week on over the day the clocks go forward is saved with its start at midnight a week on, not at eleven the night before.
runtime: 0.5 s
also guarded by: plan-board-views.spec.ts (a card moved to another day in the browser, with no change of the clocks between), plan-board-card-dates.test.mjs (the same rule for a repeating card's next start)
decision: new (#4173)
