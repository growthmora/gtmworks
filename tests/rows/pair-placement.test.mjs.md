file: `pair-placement.test.mjs`
promise: The pair proof claims its browser and probes ran on another host than the install only when each side's kernel was read and their boot ids differ (`scripts/pair-placement.mjs`, #3755); the same kernel (a second container or Docker-in-Docker on the install's own runner) or an identity not read is inconclusive for that claim, never a pass.
promise: A host's identity is read from its own kernel, and from what a container on it printed; a missing file or an unreadable boot id leaves it unread (#3755).
runtime: 0.1 s
also guarded by: `./ci.sh install pair-handoff`, pair-handoff-verdict.test.mjs
decision: new
