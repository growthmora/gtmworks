file: `components/settings-routines-reveal.test.tsx`
promise: Settings › Routines opened from an Activity log line at a Routine's Engine id and its Agent brings that Agent's own row into view and marks it: not another Agent's row holding a job of the same id, not an Agent's details row of the same Routine drawn earlier in the page, and not a Routine of the same Agent that took the renamed one's old name (#3530).
runtime: 0.5 s
also guarded by: activity-log.spec.ts (the link journey)
decision: new (#3530)
