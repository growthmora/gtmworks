#!/bin/sh
# Probe of #1488: the cards a Turn leaves on the Engine's socket (a sub-agent's work, the files a Turn changed, a message
# compaction archived), printed as docs/engine-probes/conversation-socket.md's section 10, on a throwaway Engine of the
# pinned image; then every container, volume and network it made is removed. The Engine runs with this release's managed
# configuration (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them, with one change: no Work sandbox is started, so the probe's file tools run on
# the Engine's own disk (`terminal.backend: local`) instead of the sandbox's. What a write_file call sends on the socket
# and stores in the session does not depend on where its file is. About a minute.
#
#   sh docs/engine-probes/conversation-socket/cards.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/cards.sh   leave the stack up afterwards (stack.sh down conversation-cards)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
grep -q '^  backend: local$' "$MANAGED" || { echo "scripts/engine-managed.yml changed shape: the probe could not run its files locally" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-cards node "$HERE/cards.mjs"
