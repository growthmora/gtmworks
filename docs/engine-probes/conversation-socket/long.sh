#!/bin/sh
# Probe of #5444: Regenerate, Rerun, a queued message's row and a branch in a session longer than gtmworks takes in one frame,
# run by gtmworks's own code and printed as part 27 of docs/engine-probes/conversation-socket.md, on a throwaway Engine of the
# pinned image; then every container, volume and network it made is removed. The Engine runs with this release's managed
# configuration (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them. No Work sandbox is started: no turn of the probe runs a command. About a minute.
#
#   sh docs/engine-probes/conversation-socket/long.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/long.sh   leave the stack up afterwards (stack.sh down conversation-long)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-long node "$HERE/long.mjs"
