file: `plan-board-clock.test.mjs`
promise: A Plan board left open follows the clock (#4191)
promise, the board's page in node with the test's own clock: a due date that goes by is drawn overdue within a minute, nothing is drawn again while nothing the clock decides has changed or a card is carried, the Calendar view's today moves on at midnight, a page back in view after a night is drawn at once, and nothing is read for any of it.
runtime: 0.5 s
also guarded by: plan-board-filter.spec.ts (a due-date filter follows the time in the browser, #1878)
decision: new (#4191)
