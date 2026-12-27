#!/bin/sh
# The probe of #5424: prints docs/engine-probes/routine-after.md's answers again on a throwaway Engine of the pinned image with
# this release's managed configuration and gtmworks's plugin, then removes it, and exits non-zero when one is not as recorded.
# About fourteen minutes: it waits for the Engine's own scheduler, which ticks once a minute, and for a retry five minutes after a
# run whose model never answered.
#
#   sh docs/engine-probes/routine-after/run.sh
#   KEEP=1 sh docs/engine-probes/routine-after/run.sh   leave the stack up afterwards (stack.sh down routine-after)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run routine-after node "$HERE/probe.mjs"
