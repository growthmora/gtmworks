#!/bin/sh
# The probe of #1108: prints docs/engine-probes/server-restart.md's answers again on a throwaway Engine of the pinned
# image, then removes it. About three minutes. gtmworks's plugin is mounted read-only where the Engine scans its bundled
# plugins and a managed configuration enables it for every profile, as an install holds it; this folder's server.py is
# the command server, run by the Engine itself (no work sandbox: what is measured is the Engine's own MCP lifecycle).
#
#   sh docs/engine-probes/server-restart/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
cat > "$MANAGED" <<'YAML'
plugins:
  enabled: [gtmworks]
  disabled: []
YAML
chmod 644 "$MANAGED"
export STACK_MOUNTS="$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$MANAGED:/etc/hermes/config.yaml:ro
$HERE/server.py:/opt/probe/server.py:ro"
sh "$HERE/../engine-stack/stack.sh" run server-restart node "$HERE/probe.mjs"
