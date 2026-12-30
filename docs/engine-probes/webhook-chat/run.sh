#!/bin/sh
# The probe of the main Agent's webhook tool (#5330): on a throwaway Engine of the pinned image with this release's managed
# configuration and gtmworks's plugin, an Administrator's messages in a chat make, test, change and delete webhooks, and signed
# events reach them through gtmworks's own public door (lib/agent-events.mjs). It prints the answers of
# docs/engine-probes/webhook-chat.md, exits non-zero when one is not as recorded, and removes everything it made. About two
# and a half minutes.
#
#   sh docs/engine-probes/webhook-chat/run.sh
#   KEEP=1 sh docs/engine-probes/webhook-chat/run.sh   leave the stack up afterwards (stack.sh down webhook-chat)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run webhook-chat node "$HERE/probe.mjs"
