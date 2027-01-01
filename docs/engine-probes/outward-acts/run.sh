#!/bin/sh
# The probe of #5939: prints docs/engine-probes/outward-acts.md's answers again on a throwaway Engine of the pinned image with
# gtmworks's plugin mounted as an install mounts it, exits non-zero when one is not as recorded, and removes everything it made.
# About two minutes.
#
#   sh docs/engine-probes/outward-acts/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$HERE/server.py:/opt/probe/server.py:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
sh "$HERE/../engine-stack/stack.sh" run outward-acts node "$HERE/probe.mjs"
