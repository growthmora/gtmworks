#!/bin/sh
# The `ssh` the Engine runs, before /usr/bin/ssh on its PATH: the same program, but for one request.
#
# Every Agent of a Company reaches its work sandbox over one ssh connection the Engine shares between them all
# (tools/environments/ssh.py: one control socket for one user, host and port). Hermes closes an Agent's terminal when its
# chat has been quiet for five minutes, when a Routine or a sub-agent ends and when a chat is closed, and it does it with
# `ssh -O exit`, which ends the shared connection at once: the render another Agent was in the middle of was cut with
# exit code 255 and no reason (docs/engine-probes/shared-connection.md). `-O stop` is ssh's own request for what was meant:
# the connection takes no new command, those running on it end by themselves, and it closes with the last one. The next
# command opens a new one.
#
# Nothing of Hermes's is changed (ADR 0044): this is a program of the container's, mounted by scripts/engine-template.yml.
count=$#
before=
while [ "$count" -gt 0 ]; do
  argument=$1
  shift
  if [ "$before" = -O ] && [ "$argument" = exit ]; then argument=stop; fi
  set -- "$@" "$argument"
  before=$argument
  count=$((count - 1))
done
exec /usr/bin/ssh "$@"
