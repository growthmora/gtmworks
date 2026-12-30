file: `plugin-code-shell.test.mjs`
promise: Before an Agent's code (`execute_code`) starts, a command says where the chat or sub-agent that runs it works, in its own shell, so a sub-agent's `cd` moves neither its parent's code nor leaves its own behind; every other tool goes on as it was called.
runtime: 1 s
also guarded by: scripts/check-engine-commands.py (a sub-agent's code on the pinned Engine, install job)
decision: new
