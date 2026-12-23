#!/bin/sh
# The probe of #4440: prints docs/engine-probes/work-faults.md's answers again on a throwaway Engine of the pinned image,
# then removes it. About four minutes.
#
#   sh docs/engine-probes/work-faults/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
cat > "$MANAGED" <<'YAML'
plugins:
  enabled: [gtmworks]
  disabled: []
platforms:
  webhook:
    enabled: true
    extra:
      host: ${API_SERVER_HOST}
      port: 8644
platform_toolsets:
  webhook: [web, vision, clarify, no_mcp]
known_plugin_toolsets:
  webhook: [gtmworks]
YAML
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/app.py:/opt/probe/app.py:ro"
sh "$HERE/../engine-stack/stack.sh" run work-faults node "$HERE/probe.mjs"
