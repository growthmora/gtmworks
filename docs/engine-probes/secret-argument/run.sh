#!/bin/sh
# The probe of #5331: is the value of an argument kept or logged when a plugin's tool calls an App from a chat? On a throwaway
# Engine of the pinned image with this release's managed configuration, it prints the answers of docs/engine-probes/secret-argument.md,
# exits non-zero when one is not as recorded, and removes everything it made. About a minute and a half.
# SHOW=1 prints the log lines too, the value taken out of them.
#
#   sh docs/engine-probes/secret-argument/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed 's/^  entries:$/  entries:\n    argprobe:\n      mcp_allowlist: [standin]/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/plugin:/opt/hermes/plugins/argprobe:ro
$HERE/server.py:/opt/probe/server.py:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run secret-argument node "$HERE/probe.mjs"
