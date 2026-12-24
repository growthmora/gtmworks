#!/bin/sh
# The probe of #4565: whether a Turn a press on an Agent's page started has an Administrator's right, on a throwaway Engine of the
# pinned image with gtmworks's plugin mounted as an install mounts it. It prints the answers of docs/engine-probes/page-press.md,
# exits non-zero when one is not as recorded, and removes everything it made. About a minute.
#
#   sh docs/engine-probes/page-press/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/page-press/run.sh   leave the stack up (stack.sh down page-press)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=page-press
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$STACK" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
[ "${PROBE_KEEP:-0}" = 1 ] || trap 'sh "$STACK" down "$NAME"' EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/probe.mjs"
