file: `plugin-code-shell.test.mjs`
promise: Each run of an Agent's code (`execute_code`) has a shell of its own, in which a command first says where its chat or sub-agent works, so no other command's folder becomes the code's; every other tool goes on as it was called.
runtime: 1 s
also guarded by: scripts/check-engine-commands.py (a sub-agent's code on the pinned Engine, install job)
decision: new
