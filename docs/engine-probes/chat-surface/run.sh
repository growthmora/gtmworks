#!/bin/sh
# Prints docs/engine-probes/chat-surface.md's answers again on a throwaway Engine of the pinned image, then removes it.
# The Engine runs with this release's managed configuration and a copy of gtmworks's plugin, so the probe can start it on
# older words, open chats, and load this release's as an update does. About three minutes.
#
#   sh docs/engine-probes/chat-surface/run.sh
#   KEEP=1 sh docs/engine-probes/chat-surface/run.sh   leave the stack up afterwards (stack.sh down chat-surface)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
COPY=$(mktemp -d)
cp -R "$REPO/lib/engine/gtmworks-plugin" "$COPY/gtmworks"
chmod -R a+rX "$COPY"
export PLUGIN_COPY="$COPY/gtmworks"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$PLUGIN_COPY:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run chat-surface node "$HERE/probe.mjs"
