#!/bin/sh
# The team-routine probe of #1352: prints the answers of docs/engine-probes/team-routine.md again on the pinned image,
# in a throwaway container with a throwaway home, and removes it. About ten seconds once the image is here.
#
#   sh docs/engine-probes/team-routine/run.sh
#   ENGINE_IMAGE=mirror.gcr.io/nousresearch/hermes-agent:v0.23.0 sh docs/engine-probes/team-routine/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
PINNED=$(sed -n 's/^ *image: \(nousresearch\/hermes-agent:[^ ]*\)$/\1/p' "$REPO/scripts/engine-template.yml" | head -1)
IMAGE=${ENGINE_IMAGE:-$PINNED}
docker run --rm --entrypoint sh -e HERMES_HOME=/tmp/probe-home \
  -v "$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" -v "$HERE:/opt/probe:ro" "$IMAGE" \
  -c 'mkdir -p /tmp/probe-home && cd /opt/hermes && exec /opt/hermes/.venv/bin/python /opt/probe/probe.py'
