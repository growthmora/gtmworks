file: `saved-sign-ins.test.mjs`
promise: The Company's saved sign-ins as the Engine's own vault keeps them (#5403, ADR 0098): the list holds a site, a name, a label and a day and no password, and only the vault's own sign-ins; no sign-in, a vault that cannot be opened and an Engine that does not answer are told apart, and nothing is written to a vault that cannot be opened; an add is refused for a site and name already there; a change sends only what was given, over the sign-in as it was read; one is removed alone; a write whose answer was lost is looked for before anything is said of it; a site is the origin of what was typed.
runtime: 1 s
also guarded by: docs/engine-probes/vault/probe.mjs (the pinned Engine), settings-sign-ins.spec.ts (the whole path)
decision: new (#5403)
