file: `engine-read-plans.test.mjs`
promise: #2478: each part of Settings (Models, Apps, Learning, Routines: sign-ins, keys, each Provider's models, model choices, speech-to-text, the Apps list, Learning and Routines) of a Company of 20 Agents is one call to the Engine, however many Agents it has.
promise: Over the Hermes wire fake: the part is read call by call (at least a call per Agent)
promise, then inside a read scope, where it asks gtmworks's plugin once for every Engine read route it needs (the sign-ins of each profile beside the root's, though only a root lacking a provider uses them)
promise; the two answers are equal, and the second takes no call to the Engine but the batch.
promise: The five parts of Models read together ask for each route once: a route another part is asking is waited for.
promise: The Models page of a Company of 20 Agents sharing an OpenCode Go key asks the Engine for every profile's key and address in the one call (call by call it is two for each profile), reads the provider once, not again within five minutes, and offers the models it offered before (#2499).
runtime: 1 s
also guarded by: settings-engine-fanout.spec.ts (the same in the browser, each call 150 ms)
decision: new
decision, extended (#2499)
