file: `fake-hermes-socket/watch.mjs`
promise: helper of `fake-hermes-socket.mjs` (#2079): the watch of a Bot Chat as `docs/engine-probes/team-chat-viewer.md` recorded it (spec #2076)
promise, a viewer's `session.resume` on the chat's stored id answers `running`, the turn's execution generation, the last sequence and the prompts it waits on, and is sent each frame of a turn in the recorded order (`session.info`, `message.start`, `agent.step`, `thinking.delta`, `tool.generating`, `tool.start`, `tool.complete`, `session.usage`, `message.delta`, `message.complete`) with its generation, admission and sequence
promise, a viewer that joins mid-turn is sent the rest only; `session.interrupt` with the turn's generation ends it with the Engine's own stopped line and a stale generation is refused; a question and a Permission request wait until `clarify.respond` or `approval.respond` settles them, the first answer winning
runtime: —
also guarded by: `fake-hermes-watch.test.mjs`
decision: helper
decision, new (#2079)
