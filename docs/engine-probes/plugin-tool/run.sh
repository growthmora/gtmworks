#!/bin/sh
# Probe C of spec #822 (#828, #829), re-run for the plugin's new place (#1056, spec #1054): prints
# docs/engine-probes/plugin-tool.md's answers again on a throwaway Engine of the pinned image, then removes it. About five
# minutes. The plugin is mounted read-only where the Engine scans its bundled plugins, and a managed configuration enables
# it for every profile, as an install holds it. The probe runs in a container on the stack's own network, so a machine
# whose host has no route to the Engine's private address still reaches it as gtmworks does.
#
#   sh docs/engine-probes/plugin-tool/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
cat > "$MANAGED" <<'YAML'
# The probe's managed configuration: gtmworks's plugin, mounted beside the Engine's own bundled plugins, enabled for every
# profile with the list of disabled plugins pinned empty (scripts/engine-managed.yml holds this for an install).
plugins:
  enabled: [gtmworks]
  disabled: []
YAML
# The Engine's user (10000) reads it, as an install's managed file is read.
chmod 644 "$MANAGED"
export STACK_MOUNTS="$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$MANAGED:/etc/hermes/config.yaml:ro"
KEEP=1 sh "$HERE/../engine-stack/stack.sh" up plugin-tool
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
trap 'sh "$HERE/../engine-stack/stack.sh" down plugin-tool; rm -f "$MANAGED"' EXIT INT TERM
# shellcheck disable=SC1090
set -a; . "$STATE/plugin-tool.env"; set +a
# The probe runs in a container on the stack's own network, so a machine whose host has no route to the Engine's private
# address still reaches it as gtmworks does. It is the app image the checkout builds (a glibc Node the host's docker binary
# runs in), mounted read-only with the host's docker socket.
PROBE_IMAGE=$(sed -n '/^  web:$/,/^  [a-z]/s/^    image: //p' "$REPO/docker-compose.install.yml" | head -n 1)
[ -n "$PROBE_IMAGE" ] || PROBE_IMAGE=gtmworks-local:local
# The host's docker socket, rootless or not, and the address the probe's docker binary reaches it by.
SOCKET=${DOCKER_HOST:-}
SOCKET=${SOCKET#unix://}
[ -n "$SOCKET" ] && [ -S "$SOCKET" ] || SOCKET=/var/run/docker.sock
docker rm -f probe-plugin-tool-probe >/dev/null 2>&1 || true
docker run --rm --name probe-plugin-tool-probe --network "$ENGINE_NETWORK" --user 0 -v "$REPO:/repo:ro" -w /repo \
  -v "$SOCKET:/var/run/docker.sock" -v /usr/bin/docker:/usr/local/bin/docker:ro -e DOCKER_HOST=unix:///var/run/docker.sock \
  -e ENGINE_RUN -e ENGINE_MANAGE -e ENGINE_KEY -e ENGINE_CONTAINER -e ENGINE_VOLUME -e ENGINE_NETWORK -e ENGINE_IMAGE -e MODEL_ADDRESS \
  --entrypoint node "$PROBE_IMAGE" docs/engine-probes/plugin-tool/probe.mjs
