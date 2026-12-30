#!/bin/sh
# A command that asks for permission (#4864): the pinned Engine, with the install's own managed settings and gtmworks's plugin,
# runs a private Conversation's Turn whose model asks for `rm -rf` of a folder. Prints whether the question reaches the person on
# the Conversation's socket, what a no and a yes each do, and what a Stop does while it waits; then what a Routine's Run, with
# nobody there, may do and what stays refused in it (#5582). The work sandbox is a bare ssh
# server that writes down each command it is given. No route out; about two minutes; it exits non-zero when an answer changed.
#
#   sh docs/engine-probes/command-approval/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
SSH=$(mktemp)
trap 'rm -f "$SSH"' EXIT
# In the place of the Engine's ssh: each command it is asked to run, written down and run in the Engine's own /tmp/sandbox.
cat > "$SSH" <<'SH'
#!/bin/sh
all=" $* "
# What follows the host is the command, its words joined by spaces, as ssh sends them.
while [ $# -gt 0 ]; do case "$1" in *@*) shift; break;; esac; shift; done
case "$all" in *' -O '*|*' -N '*) exit 0;; esac
printf '%s\n' "$*" >> /tmp/probe-ssh.log
mkdir -p /tmp/sandbox && cd /tmp/sandbox
exec bash -c "$*"
SH
chmod 755 "$SSH"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$SSH:/usr/local/bin/ssh:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run command-approval node "$HERE/probe.mjs"
