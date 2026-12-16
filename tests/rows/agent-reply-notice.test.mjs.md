file: `agent-reply-notice.test.mjs`
promise: Another profile's reply coming back as the pinned Engine's process notice (#3548), read from a redacted fixture of the live handoff (`tests/fixtures/agent-reply-notice.json`): a notice the Engine clipped to 0 characters reads as the exact reply, once, only from the sender's own `process_manage` log of the same process, command, delivery (the sha256 of the runner's DM file), target and tool call, across the pages read beside it; an inline reply reads whole with the gateway's footer, its closing bracket on the line or after LF or CRLF, and bare; a failure the runner reports reads as undelivered, a clipped notice with no record (or two different ones, or a forged lookalike) reads as unread and guesses nothing; two requests at once each read their own; the wake waits on every shape once and on nothing after it.
runtime: 0.1 s
also guarded by: team-chat-agents.spec.ts (the long reply in the app and through read_team_chat)
decision: new
