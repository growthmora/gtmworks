#!/bin/sh
# The probe of the plugin's own store (#4962): four of the plugin's files open one new store at the same moment, 300 times, in
# a throwaway container of the pinned image, with gtmworks's plugin mounted as an install mounts it and its files loaded as the
# dashboard loads them. No model, no network, about 15 seconds. It exits non-zero when one opening fails.
#
#   sh docs/engine-probes/plugin-store/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
IMAGE=$(sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' "$REPO/scripts/engine-template.yml" | head -n 1)
docker run --rm --network none --entrypoint python3 -e PROBE_IMAGE="$IMAGE" -e HERMES_HOME=/tmp/data \
  -v "$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
  -v "$HERE/probe.py:/opt/probe.py:ro" -w /opt/hermes "$IMAGE" /opt/probe.py
