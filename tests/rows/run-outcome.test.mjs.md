file: `run-outcome.test.mjs`
promise: How a Conversation's Run ended, read from its record (#879): a working or unanswered Run has no end yet, a finished one ended, one the Engine no longer knows is gone, a failed or stopped one did not finish with the cause the Engine names (no model, a model refusal)
promise, and one that ran out of usage says when it resets.
runtime: 0.1 s
also guarded by: conversation-run.test.mjs (the same read on the wire fake)
also guarded by, conversation-return.spec.ts (the lines a person reads)
decision: new (#879)
