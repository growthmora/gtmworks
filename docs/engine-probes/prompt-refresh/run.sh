#!/bin/sh
# Probe of #1923: prints docs/engine-probes/prompt-refresh.md's answers again on a throwaway Engine of the pinned image,
# then removes it. The Engine runs with this release's managed configuration (scripts/engine-managed.yml, its .env and the
# file-sync hook) and gtmworks's plugin (lib/engine/gtmworks-plugin), each mounted where scripts/engine-template.yml
# mounts it, as docs/engine-probes/locked-skills/run.sh starts it. About three minutes.
#
#   sh docs/engine-probes/prompt-refresh/run.sh
#   KEEP=1 sh docs/engine-probes/prompt-refresh/run.sh   leave the stack up afterwards (stack.sh down prompt-refresh)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run prompt-refresh node "$HERE/probe.mjs"
