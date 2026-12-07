#!/bin/sh
# Probe of #1505: a Conversation linked in a message, as Hermes Desktop links a chat dropped on its composer (an
# `@session:<profile>/<id>` reference, apps/desktop/src/app/chat/session-drag.ts and composer/inline-refs.ts), on a
# throwaway Engine of the pinned image with the fake model, then every container, volume and network it made removed.
# The Engine runs with this release's managed configuration and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them. About two minutes.
#
#   sh docs/engine-probes/conversation-socket/link-chat.sh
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
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-socket node "$HERE/link-chat.mjs"
