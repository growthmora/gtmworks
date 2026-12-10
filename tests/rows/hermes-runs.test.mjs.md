file: `hermes-runs.test.mjs`
promise: A start with gtmworks's own start (#708, #876) sends one Run per idempotency key, in the conversation session, carrying the sender's note only when it has one.
promise: A completed Run names the model that answered it and the one it named, none when it ran on its profile's own; a failed Run names neither (#644).
promise: A Run that failed because the Engine has no model provider says so (`noModel`)
promise, from the pinned release's error line; any other failure does not.
promise: (#422)
promise: A Run that failed for no credit, a refused key or sign-in, or a missing model says which (`modelRefused`)
promise, from the pinned release's words; any other failure does not.
promise: (#457)
promise: A first start nothing could connect to never reached Hermes, and on a retry it is unknown (#413)
promise; after a lost answer every failure is unknown and a gateway error is never a refusal.
promise: A start the fake Engine answers late is answered with its Run when the Engine closes, so nothing is asked again of the next file's Engine (#1272).
promise: A usage limit names when it resets (#642)
promise, and a Run read is not read past the size limit.
runtime: 0.5 s
also guarded by: team-work.spec.ts
also guarded by; question-runs.test.mjs and permission-runs.test.mjs (the closer)
decision: keep
decision; the Run's start
decision, stop
decision, clarify and approval methods left the contract with the Conversation's Run (#1916)
