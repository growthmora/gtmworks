#!/bin/sh
# Probe of #4494: what the Engine does with a running turn, and with a permission request or a question that is open, when
# a second socket resumes the session and when the first one closes. It prints part 23 of
# docs/engine-probes/conversation-socket.md (lines 23.x), on a throwaway Engine of the pinned image, then removes every
# container, volume and network it made. The Engine runs as run.sh beside it runs it: this release's managed
# configuration, gtmworks's plugin, and the team-tools probe's throwaway plugin, whose tool asks the Engine's approval.
# No Work sandbox is started: no turn of the probe runs a command. About two minutes.
#
#   sh docs/engine-probes/conversation-socket/takeover.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/takeover.sh   leave the stack up afterwards (stack.sh down conversation-takeover)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed -e 's/kanban, delegation, connections, gtmworks\]/kanban, delegation, connections, gtmworks, gtmprobe]/' \
    -e 's/^  enabled: \[gtmworks\]$/  enabled: [gtmworks, gtmprobe]/' \
    "$REPO/scripts/engine-managed.yml" > "$MANAGED"
grep -q '^  enabled: \[gtmworks, gtmprobe\]$' "$MANAGED" \
  || { echo "scripts/engine-managed.yml changed shape: the probe could not enable its plugin" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$REPO/docs/engine-probes/team-tools/plugin:/opt/hermes/plugins/gtmprobe:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run conversation-takeover node "$HERE/takeover.mjs"
