file: `plan-board-timers.test.mjs`
promise: The Plan board's timers have one owner across two running versions (#4495): one that stands by does nothing; they pass once the pass under way has ended, and back, never two passes at once; another takes over when the owner is gone or its connection breaks; and two that each believe they own them are seen.
runtime: 0.6 s
also guarded by: install proof by hand (`pages-switch`), `plan-board-reminders.spec.ts`
decision: new (#4495)
