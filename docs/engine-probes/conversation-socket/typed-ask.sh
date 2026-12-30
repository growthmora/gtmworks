#!/bin/sh
# Probe of #5400: what the pinned Engine keeps of a person's message on its row when its Bot Screen started or stopped just
# before it, printed as part 25 of docs/engine-probes/conversation-socket.md (lines 25.x), on a throwaway Engine of the
# pinned image; then every container, volume and network it made is removed. The Engine runs with this release's managed
# configuration and gtmworks's plugin, but for two lines: its model takes pictures, and its Screen is on its own machine,
# where the probe says a Screen is up by writing the two files the Engine watches. About two and a half minutes.
#
#   sh docs/engine-probes/conversation-socket/typed-ask.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/typed-ask.sh   leave the stack up afterwards (stack.sh down conversation-typed-ask)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed 's/^bot_desktop:$/bot_desktop:\n  placement: gateway/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
printf 'model:\n  supports_vision: true\n' >> "$MANAGED"
chmod 0644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-typed-ask node "$HERE/typed-ask.mjs"
