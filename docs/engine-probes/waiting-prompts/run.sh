#!/bin/sh
# The probe of #5081: which message of an Agent's Team chat waits for a person's answer, on a throwaway Engine of the
# pinned image with gtmworks's plugin mounted as an install mounts it. It prints the answers of docs/engine-probes/waiting-prompts.md,
# exits non-zero when one is not as recorded, and removes everything it made. About a minute.
#
#   sh docs/engine-probes/waiting-prompts/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/waiting-prompts/run.sh   leave the stack up (stack.sh down waiting-prompts)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=waiting-prompts
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$STACK" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
[ "${PROBE_KEEP:-0}" = 1 ] || trap 'sh "$STACK" down "$NAME"' EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/probe.mjs"
