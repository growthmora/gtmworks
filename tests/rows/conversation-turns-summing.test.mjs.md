file: `conversation-turns-summing.test.mjs`
promise: While the Engine sums up a long Conversation before it answers, the Turn's page is told so and told when it is over: on `compacting` and its end, on the first word, and at the Turn's end; a page opened in the middle is told too (#5481).
runtime: 0.5 s
also guarded by: live-steps.spec.ts (the line on the app, through a reload)
also guarded by, components/live-steps.test.tsx (the line)
also guarded by; docs/engine-probes/side-job-refusals/run.sh (the real Engine)
decision: new (#5481)
