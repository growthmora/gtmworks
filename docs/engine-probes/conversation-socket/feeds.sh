#!/bin/sh
# Probe of #1485: what a Conversation's Turn on the socket feeds besides its reply, read on a throwaway Engine of the
# pinned image (the model that served a Turn the fallback chain moved, a delete while a Turn runs, the stored row's
# usage). It prints the lines of docs/engine-probes/conversation-socket.md's section 6, then removes every container,
# volume and network it made. About a minute and a half.
#
#   sh docs/engine-probes/conversation-socket/feeds.sh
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
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-feeds node "$HERE/feeds.mjs"
