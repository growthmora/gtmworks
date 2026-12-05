#!/bin/sh
# Probe of #1313: prints docs/engine-probes/conversation-socket.md's answers again on a throwaway Engine of the pinned
# image, then removes every container, volume and network it made. The Engine runs with this release's managed
# configuration (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin
# (lib/engine/gtmworks-plugin), each mounted where scripts/engine-template.yml mounts it, and with the team-tools probe's
# throwaway plugin (team-tools/plugin, a tool whose hook asks the Engine's approval) enabled beside it. No Work sandbox is
# started: no turn of the probe runs a command. The probe drives one profile's chat over the management listener's
# JSON-RPC socket (/api/ws) as Hermes Desktop does. About two minutes; the Engine starts twice as the stack comes up
# and once more when the probe restarts it.
#
#   sh docs/engine-probes/conversation-socket/run.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/run.sh   leave the stack up afterwards (stack.sh down conversation-socket)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
# The install's managed file, with the probe's plugin enabled and offered beside gtmworks's.
sed -e 's/kanban, delegation, connections, gtmworks\]/kanban, delegation, connections, gtmworks, gtmprobe]/' \
    -e 's/^  enabled: \[gtmworks\]$/  enabled: [gtmworks, gtmprobe]/' \
    "$REPO/scripts/engine-managed.yml" > "$MANAGED"
# Every toolset list that offers gtmworks's plugin offers the probe's beside it.
[ "$(grep -c 'connections, gtmworks, gtmprobe\]' "$MANAGED")" = "$(grep -c 'connections, gtmworks\]' "$REPO/scripts/engine-managed.yml")" ] \
  && [ "$(grep -c 'connections, gtmworks\]' "$REPO/scripts/engine-managed.yml")" -gt 0 ] && grep -q '^  enabled: \[gtmworks, gtmprobe\]$' "$MANAGED" \
  || { echo "scripts/engine-managed.yml changed shape: the probe could not enable its plugin" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$REPO/docs/engine-probes/team-tools/plugin:/opt/hermes/plugins/gtmprobe:ro"
# As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-socket node "$HERE/probe.mjs"
