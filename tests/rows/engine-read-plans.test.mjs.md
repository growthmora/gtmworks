file: `engine-read-plans.test.mjs`
promise: #2478: each part of Settings (Models, Apps, Learning, Routines: sign-ins, keys, each Provider's models, model choices, speech-to-text, the Apps list, Learning and Routines) of a Company of 20 Agents is one call to the Engine, however many Agents it has.
promise: Over the Hermes wire fake: the part is read call by call (at least a call per Agent)
promise, then inside a read scope, where it asks gtmworks's plugin once for every Engine read route it needs (the sign-ins of each profile beside the root's, though only a root lacking a provider uses them)
promise; the two answers are equal, and the second takes no call to the Engine but the batch.
promise: The five parts of Models read together ask for each route once: a route another part is asking is waited for.
promise: The Providers part asks for the shared space's model list and its key and address alone, and an Agent's model list only once the sign-ins say a subscription is read on that Agent (a second call); the Apps part asks for one catalogue, the Company's own profile's, and each Agent's apps read against it equal its own catalogue's for every form of a server's `enabled` (#2478, the production reading after the one call).
promise: The Models page of a Company of 20 Agents sharing an OpenCode Go key asks the Engine for every profile's key and address in the one call (call by call it is two for each profile), reads the provider once, not again within five minutes, and offers the models it offered before (#2499).
promise, #3274: the sign-ins of a Company of 20 Agents are one call holding the root's three routes and every profile's own, whether the root holds both sign-ins or lacks one.
promise, the Models screen's first read for 20 Agents asks one settings description, the shared space's list alone and each profile's cheap reads, and one Agent's picker asks its own list in one call (#2997).
promise, one stalled route of the Routines or the keys' quota of 20 Agents is lost to that Agent alone: one call, no second ask of it, a read that is no good one, and a listener not marked slow (#2521, #3433, #4215).
promise, the usage of 20 Agents, and one Agent's own, are one call to the Engine each and read what the calls one by one read (#4237).
promise: The Apps part names no catalogue while the one last read of that Engine is kept, sees an App turned on all the same, and reads it again after a write to the Engine (#4354).
promise: Which models a Company of 20 Agents is offered is one call to the Engine whoever asks, inside a Settings part's scope or outside any, and one more for the lists a key and a subscription of one provider share (#4403).
promise: The tools' keys, the web search and the video backend of Settings › Tools are one call to the Engine each for 20 Agents, each Agent's own told apart (#4405).
promise: So is what each of them holds as its Mixture of Agents, and what their Routines did this week (#4510).
runtime: 17 s
also guarded by: settings-engine-fanout.spec.ts (the same in the browser, each call 150 ms)
decision: new
decision, extended (#2499)
decision, extended (#2478, the production reading)
decision, extended (#2997)
decision, extended (#3274)
decision, extended (#4215)
decision, extended (#4354)
decision, extended (#4403)
decision, extended (#4237)
decision, extended (#4405)
