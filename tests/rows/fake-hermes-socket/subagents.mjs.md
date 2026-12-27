file: `fake-hermes-socket/subagents.mjs`
promise: helper of `fake-hermes-socket.mjs` (#1488, #5412): the sub-agents delegate_task hands work to, on a private session and a Bot Chat, with `subagent.list` and `subagent.interrupt` as the probe recorded them
runtime: —
also guarded by: `conversation-turns-subagents.test.mjs`, `conversation-turns-shelf.test.mjs`
decision: helper
decision, new (#5412)
