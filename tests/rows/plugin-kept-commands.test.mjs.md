file: `plugin-kept-commands.test.mjs`
promise: A command an Agent left running in the work sandbox is found again after the Engine restarts, by the process that served its chat, so `process` reads and stops it and its end is told; one whose end was told already is not told twice, and one the sandbox's own restart ended is told as lost.
promise: No key of the command is written down.
runtime: 1 s
also guarded by: scripts/check-engine-commands.py (the pinned Engine's own registry, install job)
decision: new
