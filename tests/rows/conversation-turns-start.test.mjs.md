file: `conversation-turns-start.test.mjs`
promise: Stop pressed before the Agent has started ends the Turn stopped, nothing of it runs, and the next message goes (`lib/engine/turns/stop.mjs`, #4183)
promise: An Agent the Engine cannot start ends its message failed, though the Engine sends no start (`lib/engine/turns/events.mjs`, #4183)
promise: A message the Engine let go with one error event and no end is ended failed, and an error beside a Turn still starting ends nothing (#4183)
runtime: 1 s
also guarded by: docs/engine-probes/conversation-socket/not-started.sh (the pinned Engine's own frames)
decision: new (#4183)
