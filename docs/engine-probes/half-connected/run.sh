#!/bin/sh
# The probe of #5851: prints docs/engine-probes/half-connected.md's answers again on a throwaway Engine of the pinned
# image, then removes it. About a minute. The Engine's own runtime.py is mounted with one change, for this probe alone:
# the loop its Apps' connections run on starts 0.2 s late, so the race an install meets once in a long while is met at
# every start. gtmworks's plugin is mounted as an install holds it, and app-reload/'s server.py is the App.
#
#   sh docs/engine-probes/half-connected/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
IMAGE=$(sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' "$REPO/scripts/engine-template.yml" | head -n 1)
LATE=$(mktemp -d)
trap 'rm -rf "$LATE"' EXIT
docker run --rm --entrypoint cat "$IMAGE" /opt/hermes/tools/mcp/runtime.py \
  | sed 's/target=loop\.run_forever,/target=lambda: (time.sleep(0.2), loop.run_forever()),/' > "$LATE/runtime.py"
chmod 755 "$LATE"
grep -q 'time.sleep(0.2), loop.run_forever' "$LATE/runtime.py" || { echo 'the pinned Engine starts its loop another way: read tools/mcp/runtime.py _ensure_mcp_loop' >&2; exit 1; }
export STACK_MOUNTS="${PLUGIN:-$REPO/lib/engine/gtmworks-plugin}:/opt/hermes/plugins/gtmworks:ro
$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/docs/engine-probes/app-reload/server.py:/opt/probe/server.py:ro
$LATE/runtime.py:/opt/hermes/tools/mcp/runtime.py:ro"
sh "$HERE/../engine-stack/stack.sh" run half-connected node "$HERE/probe.mjs"
