file: `conversation-turns-team-shelf.test.mjs`
promise: The goal and the loop of a Team chat (#5069, ADR 0097) are read as the watch attaches and told to every reader at each change; one of six acts goes through the plugin's `control` call and names nothing else, and each reader is told what it did.
promise: A goal goes on by itself, a Stop during its Turn or a loop's run begins no further Turn until a Resume, and a Member's message in between is answered and the goal goes on after it.
promise: A plugin of an earlier release, an Engine out of reach and an act the route does not name are told apart, and the chat's Turns are followed all the same.
promise: (#5553) A Team chat's goal with a gate has it removed as the watch reads it or is told of it; one without is left alone; one whose gate cannot be removed is paused, and paused again when resumed.
runtime: 1 s
also guarded by: plugin-team-watch.test.mjs (the plugin's route itself)
also guarded by; docs/engine-probes/team-chat-viewer.md, question 7 (the pinned Engine)
decision: new (#5069)
