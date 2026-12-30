#!/bin/sh
# The probe of a webhook's secret put into a Vercel project from a chat (#5331): on a throwaway Engine of the pinned image with this
# release's managed configuration and gtmworks's plugin, an Administrator's messages have the main Agent send it to a stand-in for
# Vercel's server. It prints the answers of docs/engine-probes/webhook-vercel.md, exits non-zero when one is not as recorded, and
# removes everything it made. About a minute and a half.
#
#   sh docs/engine-probes/webhook-vercel/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
PLUGIN=$(mktemp -d)
trap 'rm -rf "$PLUGIN"' EXIT
cp -R "$REPO/lib/engine/gtmworks-plugin/." "$PLUGIN"
# The plugin sends a secret to Vercel's own address alone; here the stand-in's is that address, and nothing else is changed.
sed -i 's|^SERVER = .*|SERVER = ("http", "127.0.0.1:9777")|' "$PLUGIN/vercel_env.py"
grep -q '^SERVER = ("http", "127.0.0.1:9777")$' "$PLUGIN/vercel_env.py"
chmod -R a+rX "$PLUGIN"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$PLUGIN:/opt/hermes/plugins/gtmworks:ro
$HERE/../secret-argument/server.py:/opt/probe/secret_argument.py:ro
$HERE/server.py:/opt/probe/vercel.py:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run webhook-vercel node "$HERE/probe.mjs"
