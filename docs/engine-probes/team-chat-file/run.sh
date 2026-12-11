#!/bin/sh
# Probe of the team chat spec of 2026-12 (#2079): does a Run started in a Bot Chat take a file with its message, and where
# does the file land? Prints docs/engine-probes/team-chat-file.md's answers again on a throwaway Engine of the pinned
# image, then removes it. The Engine runs with the install's managed configuration mounted where
# scripts/engine-template.yml mounts it; no Work sandbox is needed, because the probe's turns call no terminal. The probe
# uses only the Engine's routes. About two minutes.
#
#   sh docs/engine-probes/team-chat-file/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro"
# As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run team-chat-file node "$HERE/probe.mjs"
