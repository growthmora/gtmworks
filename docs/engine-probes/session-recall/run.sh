#!/bin/sh
# The probe of what an Agent recalls in a chat (ADR 0072): prints docs/engine-probes/session-recall.md's answers again in a
# throwaway container of the pinned image, with gtmworks's plugin mounted as an install mounts it and a stand-in for
# gtmworks's answer. No model, no network, about half a minute. It exits non-zero when an answer is not as recorded.
#
#   sh docs/engine-probes/session-recall/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
IMAGE=$(sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' "$REPO/scripts/engine-template.yml" | head -n 1)
docker run --rm --network none --entrypoint python3 -e PROBE_IMAGE="$IMAGE" -e HERMES_HOME=/tmp/data -e API_SERVER_KEY=probe-only-key -e GTMWORKS_APP_ADDRESS=http://127.0.0.1:8099 \
  -v "$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro" \
  -v "$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
  -v "$HERE/probe.py:/opt/probe.py:ro" -w /opt/hermes "$IMAGE" /opt/probe.py
