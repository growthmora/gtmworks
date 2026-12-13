file: `stopped-turn.test.mjs`
promise: #1330: a turn its person stopped, read back from the Engine's session as the pinned release keeps it (docs/engine-probes/stopped-turn.md).
promise: The row that closes it is told from a reply and from a turn that failed with an error; the Agent's words are its partial reply, else what it wrote beside a step, never the Engine's own "Operation interrupted" line or failed-turn boundary; a question it asked that nobody answered is given back to be drawn closed, an answered one is not; the row that closes a turn a rate limit ended is told, and is no stop (#1493).
promise: (#3028) A rate limit is read from a failed turn's boundary by either of its codes (`rate_limit`, `upstream_rate_limit`), its reset only when a date holds it, never from a stop's boundary or another error; the surface it reads is the ready-made marks' (#3197).
promise: A bare failed-turn boundary is a turn that did not finish, and only one marked `interrupted` by its person's stop is a stop.
promise: (#3194)
runtime: 0.1 s
also guarded by: conversation-steer.spec.ts (the stopped turn drawn after the next message, a reload and in a second tab)
also guarded by; tests/components/conversation.test.tsx (the turn and its note drawn)
decision: new (#1330)
decision, extended (#3194)
