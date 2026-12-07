#!/bin/sh
# Probe of #1508: the shelf on the Engine's socket (a background process, the goal, the to-do list),
# printed as docs/engine-probes/conversation-socket.md's section 13, on a throwaway Engine of the
# pinned image; then every container, volume and network it made is removed. The Engine runs with this release's managed
# configuration (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them, with one change: no Work sandbox is started, so the probe's commands run on
# the Engine's own disk (`terminal.backend: local`) instead of the sandbox's. Where a command runs does not change
# what the socket says of it. About two minutes.
#
#   sh docs/engine-probes/conversation-socket/shelf.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/shelf.sh   leave the stack up afterwards (stack.sh down conversation-shelf)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
grep -q '^  backend: local$' "$MANAGED" || { echo "scripts/engine-managed.yml changed shape: the probe could not run its commands locally" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-shelf node "$HERE/shelf.mjs"
