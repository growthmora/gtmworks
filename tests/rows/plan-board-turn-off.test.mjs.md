file: `plan-board-turn-off.test.mjs`
promise: The Plan board's own work stops for a Company it is off for (#1798): the reminder poll and the email pass ask `public.plan_board_on`, as the Add-on's gate does, and visit only the Companies it is on for; each reminder transaction asks again at its insert, and a captured email batch asks again for each recipient, so a turn-off mid-pass sends nothing; the push sends nothing for one it is off for, reading no browser.
runtime: 0.2 s
also guarded by: addons.spec.ts (the reminder poll on the real database, off and on again)
also guarded by, plan-board-board.spec.ts (a due reminder recorded while it is on)
decision: new (#1798)
