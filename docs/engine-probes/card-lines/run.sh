#!/bin/sh
# Probe of #1163: prints docs/engine-probes/card-lines.md's answers again on a throwaway Engine of the pinned image,
# then removes it. The Engine runs with this release's managed configuration (scripts/engine-managed.yml, its .env and the
# file-sync hook) and gtmworks's plugin (lib/engine/gtmworks-plugin), each mounted where scripts/engine-template.yml
# mounts it. No Work sandbox is started: no turn of the probe runs a command, and a Card's worker needs none. About a minute and a half.
#
#   sh docs/engine-probes/card-lines/run.sh
#   KEEP=1 sh docs/engine-probes/card-lines/run.sh   leave the stack up afterwards (stack.sh down card-lines)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
# As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run card-lines node "$HERE/probe.mjs"
