#!/bin/sh
# The team-routine probe of #1547: prints the answers of docs/engine-probes/team-routine.md's "Sent to the team chat"
# again on a throwaway Engine of the pinned image, with gtmworks's plugin mounted as an install mounts it, then removes
# it. About two minutes: the Engine's own start, a main Agent's Run that calls the routine tool, and one Routine run.
#
#   sh docs/engine-probes/team-routine/chat.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
if [ -z "${ENGINE_CONTAINER:-}" ]; then
  export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
  export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
  exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run team-routine-chat sh "$HERE/chat.sh"
fi
exec node "$HERE/chat.mjs"
