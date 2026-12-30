file: `conversation-turns-silent.test.mjs`
promise: On the fake Engine's socket a Turn that only reacts tells its Step, the reaction and its end, and never a letter of the marker, in a private Conversation and in a Team chat's watch; a normal reply streams as it did (#4679).
promise: Words held while they may be a marker go with the Turn when another web process takes it (#4679).
runtime: 1 s
also guarded by: silent-reply.test.mjs (the rule), takeover.test.mjs (what a hand-over carries)
decision: new (#4679)
