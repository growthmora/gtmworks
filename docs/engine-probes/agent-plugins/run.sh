#!/bin/sh
# The probe of #4564: plugins of Hermes's catalogue on an Agent, those that break included, with other Agents at work in the
# same throwaway Engine of the pinned image, gtmworks's plugin and managed configuration mounted as an install mounts them. It
# prints the answers of docs/engine-probes/agent-plugins.md, exits non-zero when one is not as recorded, and removes
# everything it made. About three minutes.
#
#   sh docs/engine-probes/agent-plugins/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/agent-plugins/run.sh   leave the stack up (stack.sh down agent-plugins)
#   PROBE_ONLY=chats,kinds sh docs/engine-probes/agent-plugins/run.sh   those parts alone (chats, breaks, switch, trial, never, kinds, outside, restart, catalogue)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=agent-plugins
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch
UV_FIND_LINKS=/opt/probe/wheels"
KEEP=1 sh "$STACK" up "$NAME"
[ "${PROBE_KEEP:-0}" = 1 ] || trap 'sh "$STACK" down "$NAME"' EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
docker exec -i -u root "$ENGINE_CONTAINER" sh < "$HERE/fixtures.sh"
cd "$REPO"
node "$HERE/probe.mjs"
