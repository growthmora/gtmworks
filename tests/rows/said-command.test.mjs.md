file: `said-command.test.mjs`
promise: A chat opened from an Agent's Learning tab has only /refine, /learn with what to learn from, or /bundles written in its box, never sent for the person, and one opened from its Routines tab only /loop or /heartbeat started for them to finish, or /suggestions (#3707).
runtime: 0.1 s
also guarded by: agent-learning.spec.ts (the Learning tab opening a chat with the command in its box); routine-options.spec.ts (the Routines tab's In a chat links)
decision: new (#3707)
