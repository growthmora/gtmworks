file: `sandbox-agent-code.test.mjs`
promise: An Agent's Python code (Hermes's `execute_code`) starts in the folder its chat works in, as Hermes tells the Agent, so a file it makes by name is where the Agent's other tools and its person find it.
promise: After that code, the chat's file tools still look in its own folder and not in the whole sandbox.
promise: Code nobody waits for any more, after Stop or a restart of the Engine, ends with what it started; code that is waited for runs on.
runtime: 10 s
also guarded by: scripts/check-engine-commands.py (the pinned Engine's own kernel, install job)
decision: new
