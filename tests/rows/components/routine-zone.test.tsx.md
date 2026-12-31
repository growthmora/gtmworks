file: `components/routine-zone.test.tsx`
promise: A reader whose clock reads a Routine's time otherwise is told the Routine's zone at its schedule, last run, next run and the change form's time, only once the page is hydrated; a reader on the Routine's own clock is told none.
runtime: 0.3 s
also guarded by: agent-routines.test.mjs (the rule)
decision: new (a Routine's times stay in its own zone)
