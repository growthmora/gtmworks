#!/bin/sh
# The probe of #4563: an Agent offers a Skill of the hub in a chat, on a throwaway Engine of the pinned image with gtmworks's
# plugin mounted as an install mounts it. It prints the answers of docs/engine-probes/skill-box.md, exits non-zero when one is
# not as recorded, and removes everything it made. About two minutes.
#
#   sh docs/engine-probes/skill-box/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/skill-box/run.sh   leave the stack up (stack.sh down skill-box)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=skill-box
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
mkdir -p "$STATE"
# The install's managed configuration, but with Hermes's own `catalog` toolset on, so question K1 asks what its tool answers
# in gtmworks's chats and not only that it is off.
sed -e 's/delegation, connections, gtmworks\]/delegation, connections, catalog, gtmworks]/' -e 's/desktop_ui, catalog, onboarding\]/desktop_ui, onboarding]/' \
  "$REPO/scripts/engine-managed.yml" > "$STATE/$NAME-managed.yml"
[ "$(grep -c 'connections, catalog, gtmworks' "$STATE/$NAME-managed.yml")" = 3 ] || { echo "scripts/engine-managed.yml is not the file this probe was written for" >&2; exit 1; }
export STACK_MOUNTS="$STATE/$NAME-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$STACK" up "$NAME"
[ "${PROBE_KEEP:-0}" = 1 ] || trap 'sh "$STACK" down "$NAME"' EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/probe.mjs"
