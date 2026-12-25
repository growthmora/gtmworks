#!/bin/sh
# The probe of #4198: prints docs/engine-probes/app-read.md's answers again on a throwaway Engine of the pinned image,
# then removes it. About two minutes.
#
#   sh docs/engine-probes/app-read/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
cat > "$MANAGED" <<'YAML'
plugins:
  enabled: [appread, gtmworks]
  disabled: []
  entries:
    appread:
      mcp_allowlist: [standin]
    gtmworks:
      mcp_allowlist: [meta-ads, odoo, google-analytics]
YAML
chmod 644 "$MANAGED"
export STACK_MOUNTS="$HERE/plugin:/opt/hermes/plugins/appread:ro
$MANAGED:/etc/hermes/config.yaml:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/server.py:/opt/probe/server.py:ro
$HERE/meta.py:/opt/probe/meta.py:ro
$HERE/odoo.py:/opt/probe/odoo.py:ro
$HERE/analytics.py:/opt/probe/analytics.py:ro"
sh "$HERE/../engine-stack/stack.sh" run app-read node "$HERE/probe.mjs"
