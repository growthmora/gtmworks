#!/bin/sh
# Probe of the team chat grill of 2026-11-30: prints docs/engine-probes/team-chat-viewer.md's answers again on a throwaway
# Engine of the pinned image, then removes it. The Engine runs with the install's managed configuration mounted where
# scripts/engine-template.yml mounts it; no Work sandbox is needed, because the probe's turns call no terminal. The probe
# itself uses only the Engine's routes, and viewer.py runs inside the Engine's container for the viewer's side of a chat
# (its local gateway socket). About four minutes: the Engine's own start, three turns, and one restart.
#
#   sh docs/engine-probes/team-chat-viewer/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro"
# As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run team-chat-viewer node "$HERE/probe.mjs"
