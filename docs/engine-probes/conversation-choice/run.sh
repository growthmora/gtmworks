#!/bin/sh
# The probe of #5604: the model and the thinking level of one session, picked with the Engine's own `config.set`, on a throwaway
# Engine of the pinned image with this release's managed configuration and gtmworks's plugin, mounted as an install mounts them. It
# prints the answers of docs/engine-probes/conversation-choice.md, exits non-zero when one is not as recorded, and removes
# everything it made. No Work sandbox is started: no turn of the probe runs a command. About five minutes, most of them restarts.
#
#   sh docs/engine-probes/conversation-choice/run.sh
#   KEEP=1 sh docs/engine-probes/conversation-choice/run.sh   leave the stack up afterwards (stack.sh down conversation-choice)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-choice node "$HERE/probe.mjs"
