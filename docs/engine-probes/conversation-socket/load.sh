#!/bin/sh
# Load of #1473: measures the Engine dashboard process under 1, 4 and 8 Conversations on a throwaway Engine of the pinned
# image, then removes every container, volume and network it made. The Engine runs with this release's managed
# configuration (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin
# (lib/engine/gtmworks-plugin), each mounted where scripts/engine-template.yml mounts it. No Work sandbox is started:
# no Turn of the load runs a command.
# load.mjs drives the Turns through gtmworks's own socket holder (lib/engine/turns.mjs) and reads the dashboard
# process's CPU and memory from /proc inside the Engine's container. A few minutes.
#
#   sh docs/engine-probes/conversation-socket/load.sh
#   HOLD=8 sh docs/engine-probes/conversation-socket/load.sh   seconds the fake model holds each reply
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
# As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-socket node "$HERE/load.mjs"
