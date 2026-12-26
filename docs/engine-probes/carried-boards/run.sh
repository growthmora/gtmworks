#!/bin/sh
# The probe of #5173: whether the lines the boards of a message travel in (lib/carried-boards.mjs) reach the pinned Engine as
# gtmworks wrote them, in a private Conversation and in a Team chat, with a file, a folder and a command named inside a board's
# name and a node's words. It prints the answers of docs/engine-probes/carried-boards.md on a throwaway Engine of the pinned image,
# with this release's managed configuration and gtmworks's plugin mounted as scripts/engine-template.yml mounts them, exits non-zero
# when one is not as recorded, then removes every container, volume and network it made. About a minute.
#
#   sh docs/engine-probes/carried-boards/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run carried-boards node "$HERE/probe.mjs"
