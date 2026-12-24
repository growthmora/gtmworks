file: `engine-ssh.test.mjs`
promise: A chat whose terminal Hermes closes no longer cuts the commands other Agents run over the one ssh connection they share: the Engine's `ssh` asks the connection to close with its last command, and every other call reaches ssh word for word, its status with it.
promise: Every Engine runs that `ssh`, and a release carries it.
runtime: 0.2 s
also guarded by: scripts/check-engine-commands.py (two real terminals on the pinned Engine, install job, agents-sandbox), docs/engine-probes/shared-connection.md
decision: new
