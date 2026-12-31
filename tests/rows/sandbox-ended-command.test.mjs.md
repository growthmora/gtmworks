file: `sandbox-ended-command.test.mjs`
promise: A command in the work sandbox is over for its Agent a moment after it ends, with its own status, also when it left something running that holds its output; what it left goes on running and may go on writing.
promise: Every byte the command wrote arrives, on each of its outputs, however slowly they are read.
promise: A program started on a terminal, as tmux starts one through the login shell, reads what is typed into it.
runtime: 8 s
also guarded by: scripts/check-engine-commands.py (the pinned Engine over its own ssh, install job)
decision: new
