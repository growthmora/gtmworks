#!/bin/sh
# The probe of #5481: a long Conversation is summed up while its Agent's chosen model for that is refused, on a throwaway Engine of
# the pinned image with gtmworks's plugin mounted as an install mounts it. It prints the answers of
# docs/engine-probes/side-job-refusals.md, exits non-zero when one is not as recorded, and removes everything it made. About a minute.
#
#   sh docs/engine-probes/side-job-refusals/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/provider.py:/opt/probe/provider.py:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
export AUX_DELAY_MS=1500
cd "$REPO"
sh "$HERE/../engine-stack/stack.sh" run side-job-refusals node "$HERE/probe.mjs"
