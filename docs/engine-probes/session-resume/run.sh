#!/bin/sh
# Probe of #3558: prints docs/engine-probes/session-resume.md's answers again on a throwaway Engine of the pinned image,
# then removes every container, volume and network it made. The Engine runs with this release's managed configuration
# (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them. About a minute.
#
#   sh docs/engine-probes/session-resume/run.sh
#   STACK_PUBLISH=1 STACK_INTERNAL=0 sh docs/engine-probes/session-resume/run.sh   a rootless Docker, which the host
#                                                                                 reaches on loopback only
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
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run session-resume node "$HERE/probe.mjs"
