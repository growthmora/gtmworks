#!/bin/sh
# The `ssh` the Engine runs, before /usr/bin/ssh on its PATH: the same program, but for two things.
#
# Every Agent of a Company reaches its work sandbox over one ssh connection the Engine shares between them all
# (tools/environments/ssh.py: one control socket for one user, host and port). Hermes closes an Agent's terminal when its
# chat has been quiet for five minutes, when a Routine or a sub-agent ends and when a chat is closed, and it does it with
# `ssh -O exit`, which ends the shared connection at once: the render another Agent was in the middle of was cut with
# exit code 255 and no reason (docs/engine-probes/shared-connection.md). `-O stop` is ssh's own request for what was meant:
# the connection takes no new command, those running on it end by themselves, and it closes with the last one. The next
# command opens a new one.
#
# And a Skill gets its own key and no other secret (ADR 0114). Hermes sends an Agent's commands the names its Skills say
# they need, `-o SendEnv=<name>`, with the values in ssh's own environment. An Agent writes Skills, so it can name anything
# its profile keeps. Hermes itself leaves out its model and tool keys; what gtmworks keeps there for something else is left
# out here: a command server's keys, an App's token, the voice key, a Claude sign-in, and each name an Agent's settings read
# (`${NAME}`), such as an App's client secret. Only on the connection the Agents' commands share, the one with a ControlPath:
# a command server's own start (lib/sandbox-command.mjs) has none, and sends the keys that are its own.
#
# Nothing of Hermes's is changed (ADR 0044): this is a program of the container's, mounted by scripts/engine-template.yml.
another() {
  case $1 in
    GTMW_KEY_* | MCP_* | DEEPGRAM_API_KEY | CLAUDE_CODE_OAUTH_TOKEN | '' | *[!A-Za-z0-9_]*) return 0 ;;
  esac
  cat /opt/data/config.yaml /opt/data/profiles/*/config.yaml 2>/dev/null | grep -qE "\\\$\{$1[:}]"
}
count=$#
before=
shared=
options=yes
while [ "$count" -gt 0 ]; do
  argument=$1
  shift
  count=$((count - 1))
  if [ "$argument" = -- ]; then options=; fi
  if [ "$before" = -O ] && [ "$argument" = exit ]; then argument=stop; fi
  if [ -n "$options" ] && [ "$before" = -o ]; then
    case $argument in
      ControlPath=*) shared=yes ;;
      # In its place, an option that says what is so already.
      SendEnv=*) if [ -n "$shared" ] && another "${argument#SendEnv=}"; then argument=BatchMode=yes; fi ;;
    esac
  fi
  set -- "$@" "$argument"
  before=$argument
done
exec /usr/bin/ssh "$@"
