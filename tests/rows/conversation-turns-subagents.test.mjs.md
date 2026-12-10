file: `conversation-turns-subagents.test.mjs`
promise: The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake, sub-agents (#1488, split from conversation-turns.test.mjs, #1753): a sub-agent a Turn hands work to is followed after the Turn ends, its Steps as they come (a path-like preview not drawn) and how it ended, a reader of the sub-agents reads each change and ends once none works and the Engine's own Turn that answers their result began (not a Turn of the person's open when they ended, and at once when that Turn began and ended while the read was away)
promise, a failed one is told failed, one working when the socket drops is followed again once it comes back with no Turn open, and one still working when the Conversation moves to another session or the Engine restarts is let go and its reader told.
runtime: 16 s
also guarded by: conversation-turn-cards.spec.ts (the card on a person's page)
also guarded by, turn-cards.test.tsx (the card from the relay)
decision: new (#1488)
decision, split by concern (#1753)
