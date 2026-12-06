#!/bin/sh
# Probe of #1502: Hermes's own commands of spec #1460 run on the Engine's socket, as Hermes Desktop runs them, on a
# throwaway Engine of the pinned image; then every container, volume and network it made removed. The Engine runs with
# this release's managed configuration (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's
# plugin (lib/engine/gtmworks-plugin), each mounted where scripts/engine-template.yml mounts it. No Work sandbox runs.
# About three minutes.
#
#   sh docs/engine-probes/conversation-socket/own-commands.sh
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
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run own-commands node "$HERE/own-commands.mjs"
