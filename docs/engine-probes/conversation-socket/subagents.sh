#!/bin/sh
# Probe of #5412: the sub-agents of a session while they work (subagent.list, subagent.interrupt and the events that follow),
# on the Engine's socket (/api/ws) and on a Bot Chat's viewer (the gateway's own socket, inside the container), printed as
# docs/engine-probes/conversation-socket.md's section 26, on a throwaway Engine of the pinned image; then every container,
# volume and network it made is removed. The Engine runs with this release's managed configuration (scripts/
# engine-managed.yml, its .env) and gtmworks's plugin, mounted where scripts/engine-template.yml mounts them, with one
# change: no Work sandbox is started (`terminal.backend: local`). About four minutes.
#
#   sh docs/engine-probes/conversation-socket/subagents.sh
#   KEEP=1 sh docs/engine-probes/conversation-socket/subagents.sh   leave the stack up afterwards (stack.sh down subagents-5412)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
PLUGIN_PACKAGE=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/gtmworks-subagents-plugin.XXXXXX")" && pwd)
trap 'rm -rf "$MANAGED" "$PLUGIN_PACKAGE"' EXIT
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
grep -q '^  backend: local$' "$MANAGED" || { echo "scripts/engine-managed.yml changed shape: the probe could not run its commands locally" >&2; exit 1; }
chmod 644 "$MANAGED"
node "$REPO/lib/engine/plugin-package-write.mjs" write "$REPO/lib/engine/gtmworks-plugin" "$PLUGIN_PACKAGE" > /dev/null
chmod -R a+rX "$PLUGIN_PACKAGE"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$PLUGIN_PACKAGE:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run subagents-5412 node "$HERE/subagents.mjs"
