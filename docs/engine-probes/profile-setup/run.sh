#!/bin/sh
# Probe of #1039: prints docs/engine-probes/profile-setup.md's answers again on a throwaway Engine of the pinned image,
# then removes it. The Engine runs with the install's managed configuration (scripts/engine-managed.yml, its .env and the
# file-sync hook) mounted where scripts/engine-template.yml mounts it, with the probe's additions merged over it
# (managed-additions.yaml), and its terminal reaches a Work sandbox of the install's own sandbox image, as an install's
# does. gtmworks's plugin is a copy of plugin/, mounted read-only where the Engine scans its bundled plugins. The probe
# changes the managed file and the plugin's folder from the host between Engine starts, as an update would. About two
# minutes: three Engine starts, some forty Runs, Routine runs and board workers.
#
#   sh docs/engine-probes/profile-setup/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
if [ -z "${ENGINE_CONTAINER:-}" ]; then
  SANDBOX_IMAGE=$(sed -n 's/^ *image: ${SANDBOX_IMAGE:-\(.*\)}$/\1/p' "$REPO/scripts/engine-template.yml" | head -1)
  docker image inspect "$SANDBOX_IMAGE" >/dev/null 2>&1 || bash "$REPO/scripts/docker-build.sh" -q -t "$SANDBOX_IMAGE" "$REPO/sandbox" >/dev/null
  export SANDBOX_IMAGE
  # The probe's own copies, which it changes while the Engine runs: the managed file and the plugin's folder.
  # Kept beside the stack's own state, and removed with it unless KEEP=1 leaves the stack up.
  PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/profile-setup-files
  rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"; chmod 755 "$PROBE_DIR"
  if [ "${KEEP:-0}" != 1 ]; then trap 'rm -rf "$PROBE_DIR"' EXIT; fi
  cp -R "$HERE/plugin" "$PROBE_DIR/plugin"
  chmod -R a+rX "$PROBE_DIR/plugin"
  export PROBE_MANAGED="$PROBE_DIR/managed.yml" PROBE_PLUGIN="$PROBE_DIR/plugin"
  node "$HERE/managed.mjs" "$PROBE_MANAGED" install additions
  export STACK_MOUNTS="$PROBE_MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$PROBE_PLUGIN:/opt/hermes/plugins/gtmworks:ro"
  # As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
  export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
  # Not exec, unlike bot-mode/run.sh: this shell holds the trap that removes the probe's files.
  sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run profile-setup sh "$HERE/run.sh"
  exit
fi

# --- inside the stack: the Work sandbox the managed `ssh` backend names (as docs/engine-probes/bot-mode/run.sh) -----
NAME=${ENGINE_CONTAINER%-engine}
WORK_NET=$NAME-work
SANDBOX=$NAME-sandbox
keys=$(mktemp -d)
docker run --rm -u 0 -v "$keys:/keys" --entrypoint ssh-keygen "$SANDBOX_IMAGE" -q -t ed25519 -N '' -C profile-setup-probe -f /keys/id_ed25519
docker run --rm -u 0 -v "$keys:/keys" --entrypoint chmod "$SANDBOX_IMAGE" 644 /keys/id_ed25519 /keys/id_ed25519.pub
docker network create --internal "$WORK_NET" >/dev/null
docker run -d --name "$SANDBOX" --network "$WORK_NET" --network-alias sandbox --cap-drop ALL --security-opt no-new-privileges:true \
  -e SSH_AUTHORIZED_KEY="$(cat "$keys/id_ed25519.pub")" "$SANDBOX_IMAGE" >/dev/null
docker network connect "$WORK_NET" "$ENGINE_CONTAINER"
docker exec -u 10000 "$ENGINE_CONTAINER" mkdir -p /opt/data/ssh
docker cp "$keys/id_ed25519" "$ENGINE_CONTAINER:/opt/data/ssh/id_ed25519"
docker exec -u 0 "$ENGINE_CONTAINER" sh -c 'chown -R 10000:10000 /opt/data/ssh && chmod 700 /opt/data/ssh && chmod 600 /opt/data/ssh/id_ed25519'
rm -rf "$keys"
until docker exec "$SANDBOX" python3 -c "import socket; socket.create_connection(('127.0.0.1',2222),3).close()" 2>/dev/null; do sleep 1; done
SANDBOX_HOSTNAME=$(docker exec "$SANDBOX" hostname)
export SANDBOX_HOSTNAME
exec node "$HERE/probe.mjs"
