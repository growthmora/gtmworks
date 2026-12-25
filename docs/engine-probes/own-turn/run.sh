#!/bin/sh
# The probe of the Turns the Engine starts by itself: which Turns of a private Conversation have an Administrator's right, on a
# throwaway Engine of the pinned image with this release's managed configuration and gtmworks's plugin, mounted as an install
# mounts them, with one change: no Work sandbox is started, so the probe's command runs on the Engine's own disk
# (`terminal.backend: local`). It prints the answers of docs/engine-probes/own-turn.md, exits non-zero when one is not as
# recorded, and removes everything it made. About a minute.
#
#   sh docs/engine-probes/own-turn/run.sh
#   KEEP=1 sh docs/engine-probes/own-turn/run.sh   leave the stack up afterwards (stack.sh down own-turn)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
grep -q '^  backend: local$' "$MANAGED" || { echo "scripts/engine-managed.yml changed shape: the probe could not run its command locally" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run own-turn node "$HERE/probe.mjs"
