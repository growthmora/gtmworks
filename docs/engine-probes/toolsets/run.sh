#!/bin/sh
# Probe of #1120: where the video tools and X search run and write on the pinned Engine, and so whether each belongs to
# every Agent. It starts the throwaway Engine of engine-stack/ (#823) with the install's own managed configuration
# (scripts/engine-managed.yml: its tool lists, the `ssh` backend, the file-sync hook) and a Work sandbox of the install's
# sandbox image, then runs the three toolsets from an Agent's Run and prints where each ran and what it wrote. It exits
# non-zero when an answer differs from the record (docs/engine-probes/toolsets.md).
#
#   sh docs/engine-probes/toolsets/run.sh
#
# KEEP=1 leaves the stack up.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
if [ -z "${ENGINE_CONTAINER:-}" ]; then
  SANDBOX_IMAGE=$(sed -n 's/^ *image: ${SANDBOX_IMAGE:-\(.*\)}$/\1/p' "$REPO/scripts/engine-template.yml" | head -1)
  docker image inspect "$SANDBOX_IMAGE" >/dev/null 2>&1 || bash "$REPO/scripts/docker-build.sh" -q -t "$SANDBOX_IMAGE" "$REPO/sandbox" >/dev/null
  export SANDBOX_IMAGE
  PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/toolsets-files
  rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"; chmod 755 "$PROBE_DIR"
  if [ "${KEEP:-0}" != 1 ]; then trap 'rm -rf "$PROBE_DIR"' EXIT; fi
  # The install's managed file, with its plugin key taken out: the probe mounts no plugin and nothing here measures one.
  node "$REPO/docs/engine-probes/profile-setup/managed.mjs" "$PROBE_DIR/managed.yml" install
  chmod 644 "$PROBE_DIR/managed.yml"
  export STACK_MOUNTS="$PROBE_DIR/managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro"
  # As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
  # AUX_DELAY_MS holds the aux model's answer so the probe sees the copy `video_analyze` writes before it deletes it;
  # HTTPS_PROXY is the fake model, which records the CONNECT x_search makes and refuses the tunnel, so the probe never
  # needs the real xAI endpoint.
  export AUX_DELAY_MS=1500
  export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch
HTTPS_PROXY=http://fake-model:8080"
  sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run toolsets sh "$HERE/run.sh"
  exit
fi

# --- inside the stack: the Work sandbox the managed `ssh` backend names (as docs/engine-probes/profile-setup/run.sh) ---
NAME=${ENGINE_CONTAINER%-engine}
WORK_NET=$NAME-work
SANDBOX=$NAME-sandbox
keys=$(mktemp -d)
docker run --rm -u 0 -v "$keys:/keys" --entrypoint ssh-keygen "$SANDBOX_IMAGE" -q -t ed25519 -N '' -C toolsets-probe -f /keys/id_ed25519
docker run --rm -u 0 -v "$keys:/keys" --entrypoint chmod "$SANDBOX_IMAGE" 644 /keys/id_ed25519 /keys/id_ed25519.pub
docker network create --internal "$WORK_NET" >/dev/null
docker run -d --name "$SANDBOX" --network "$WORK_NET" --network-alias sandbox --cap-drop ALL --security-opt no-new-privileges:true \
  -e SSH_AUTHORIZED_KEY="$(cat "$keys/id_ed25519.pub")" "$SANDBOX_IMAGE" >/dev/null
docker network connect "$WORK_NET" "$ENGINE_CONTAINER"
docker exec -u 10000 "$ENGINE_CONTAINER" mkdir -p /opt/data/ssh
docker cp "$keys/id_ed25519" "$ENGINE_CONTAINER:/opt/data/ssh/id_ed25519"
docker exec -u 0 "$ENGINE_CONTAINER" sh -c 'chown -R 10000:10000 /opt/data/ssh && chmod 700 /opt/data/ssh && chmod 600 /opt/data/ssh/id_ed25519'
rm -rf "$keys"
# The sandbox's ssh listens within a minute, or the probe stops with the reason instead of waiting forever.
waited=0
until docker exec "$SANDBOX" python3 -c "import socket; socket.create_connection(('127.0.0.1',2222),3).close()" 2>/dev/null; do
  waited=$((waited + 1))
  if [ "$waited" -ge 60 ]; then echo "the sandbox's ssh did not listen within 60 s" >&2; exit 1; fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$SANDBOX" 2>/dev/null)" != true ]; then echo "the sandbox stopped before its ssh listened" >&2; exit 1; fi
  sleep 1
done
exec node "$HERE/probe.mjs"
