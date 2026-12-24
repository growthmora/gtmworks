file: `plugin-team-writers.test.mjs`
promise: The plugin's rule for a Team chat's team tools (#4607, ADR 0085): a tool acts only when the turn recorded as it began, the author running now and the mark name one person and one message; a Member, another Agent, a Routine, a sub-agent, a turn with no author and a mark that is over are refused; a removal waits for the same Administrator's next message.
runtime: 2 s
also guarded by: docs/engine-probes/team-chat-writer/probe.mjs (the same on the pinned Engine), team-chat-administrator.spec.ts (the page)
decision: new (#4607)
