file: `sandbox-agent-code.test.mjs`
promise: An Agent's Python code (Hermes's `execute_code`) starts in the folder its chat works in, as Hermes tells the Agent, so a file it makes by name is where the Agent's other tools and its person find it.
promise: A sub-agent's code starts where the sub-agent's own `cd` went, and its parent's code where the parent works.
promise: Code nobody waits for any more, after Stop or a restart of the Engine, ends with what it started; code that is waited for runs on.
runtime: 10 s
also guarded by: scripts/check-engine-commands.py (the pinned Engine's own kernel, install job)
decision: new
