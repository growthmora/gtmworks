file: `sandbox-ended-command.test.mjs`
promise: A command in the work sandbox is over for its Agent a moment after it ends, with its own status, also when it left something running that holds its output; what it left goes on running and may go on writing.
promise: Every byte the command wrote arrives, on each of its outputs, however slowly they are read.
promise: A command that stops itself takes no CPU of the sandbox's while it is stopped, and ends with its own output and status once it goes on.
runtime: 8 s
also guarded by: scripts/check-engine-commands.py (the pinned Engine over its own ssh, install job)
decision: new
