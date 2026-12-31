file: `plugin-owned-commands.test.mjs`
promise: A command an Agent runs in the work sandbox is owned by the Engine process that waits for it, as one on Hermes's own machine is: its client leads a group of its own, goes to Hermes's owner-death supervisor, and is let go once the command returned, so what it left running on purpose is not ended.
runtime: 1 s
also guarded by: scripts/check-engine-commands.py (an Engine process ended beside a running command, install job)
decision: new
