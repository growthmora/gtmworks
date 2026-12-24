#!/bin/sh
# The probe of #4563: an Agent offers a Skill of the hub in a chat, on a throwaway Engine of the pinned image with gtmworks's
# plugin mounted as an install mounts it. It prints the answers of docs/engine-probes/skill-box.md, exits non-zero when one is
# not as recorded, and removes everything it made. About two minutes.
#
#   sh docs/engine-probes/skill-box/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/skill-box/run.sh   leave the stack up (stack.sh down skill-box)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=skill-box
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$STACK" up "$NAME"
[ "${PROBE_KEEP:-0}" = 1 ] || trap 'sh "$STACK" down "$NAME"' EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/probe.mjs"
