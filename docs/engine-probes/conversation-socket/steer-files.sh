#!/bin/sh
# Probe of #5168: a steer with an image or a file, and the row the Engine writes for a message it queues, printed
# as part 24 of docs/engine-probes/conversation-socket.md (lines 24.x), on a throwaway Engine of the pinned image; then
# every container, volume and network it made is removed. The Engine runs with this release's managed configuration
# (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them. No Work sandbox is started: the commands its turns run fail fast, which is a Step all the same. About a minute.
#
#   sh docs/engine-probes/conversation-socket/steer-files.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/steer-files.sh   leave the stack up afterwards (stack.sh down conversation-steer-files)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-steer-files node "$HERE/steer-files.mjs"
