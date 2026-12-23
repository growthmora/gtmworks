file: `plan-board-reopen-rules.test.mjs`
promise: A reopened Plan board runs its calendar rules at their next time from then on, never late (#4195)
promise, the store without its database, the test's own clock: reopening a board sets each of its calendar rules that is on to its next time from now, one for a single day gone by to none, and closing it changes none.
runtime: 0.1 s
also guarded by: plan-board-rules.test.mjs (when a calendar rule runs next), plan-board-automation.spec.ts (a rule on its schedule, through its database)
decision: new (#4195)
