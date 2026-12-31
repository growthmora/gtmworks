file: `engine-ssh.test.mjs`
promise: A chat whose terminal Hermes closes no longer cuts the commands other Agents run over the one ssh connection they share: the Engine's `ssh` asks the connection to close with its last command, and every other call reaches ssh word for word, its status with it.
promise: A Skill's own key goes with its Agent's commands, and nothing else the Agent's profile keeps does, whatever the Skill names: no command server's key, App's token or client secret, voice key or Claude sign-in; a command server still gets its own.
promise: Every Engine runs that `ssh`, and a release carries it.
runtime: 0.2 s
also guarded by: scripts/check-engine-commands.py (two real terminals on the pinned Engine, install job, agents-sandbox), docs/engine-probes/shared-connection.md
decision: new
