#!/bin/sh
# The probe of #2253 and #4450: prints docs/engine-probes/app-reload.md's answers again on a throwaway Engine of the
# pinned image, then removes it. About a minute and a half. gtmworks's plugin is mounted read-only where the Engine scans
# its bundled plugins and a managed configuration enables it for every profile, as an install holds it; this folder's server.py is the App.
#
#   sh docs/engine-probes/app-reload/run.sh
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
sh "$HERE/../engine-stack/stack.sh" run app-reload node "$HERE/probe.mjs"
