#!/bin/sh
# Probe of #3255: can an Agent open, on its first turn, the file a Member attached to its Team chat, at the path its words
# give it? Prints docs/engine-probes/team-chat-file-read.md's answers again on a throwaway Engine of the pinned image with
# a Work sandbox, then removes both. The Engine runs as an install runs it: this release's managed configuration
# (scripts/engine-managed.yml, its .env and the file-sync hook, so `ssh_sync_files: false`) and gtmworks's plugin
# (lib/engine/gtmworks-plugin), each mounted where scripts/engine-template.yml mounts it; the Company's work folder is a
# volume of its own, read-only in the Engine at /opt/data/work and the sandbox's own /work (#395), and the Agent's terminal
# runs in the sandbox over ssh. The sandbox is the install's own image (sandbox/Dockerfile), built first when it is not
# here. About three minutes once the image is built. The stack is the one docs/engine-probes/library-writes/plugin.sh
# stands up.
#
#   sh docs/engine-probes/team-chat-file-read/run.sh
#   KEEP=1 sh docs/engine-probes/team-chat-file-read/run.sh   leave the stack up afterwards (stack.sh down team-chat-read)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
WORK=probe-team-chat-read-work
if [ -z "${ENGINE_CONTAINER:-}" ]; then
  SANDBOX_IMAGE=$(sed -n 's/^ *image: ${SANDBOX_IMAGE:-\(.*\)}$/\1/p' "$REPO/scripts/engine-template.yml" | head -1)
  docker image inspect "$SANDBOX_IMAGE" >/dev/null 2>&1 || bash "$REPO/scripts/docker-build.sh" -q -t "$SANDBOX_IMAGE" "$REPO/sandbox" >/dev/null
  export SANDBOX_IMAGE
  docker volume rm "$WORK" >/dev/null 2>&1 || true
  docker volume create "$WORK" >/dev/null
  # The work folder as an install has it: owned by the sandbox's user (pn, 1000), with no Agent's folder in it yet.
  docker run --rm -v "$WORK:/work" node:22.14.0-alpine3.21 chown 1000:1000 /work
  if [ "${KEEP:-0}" != 1 ]; then trap 'docker volume rm "$WORK" >/dev/null 2>&1 || true' EXIT; fi
  export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$WORK:/opt/data/work:ro"
  export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
  cd "$REPO"
  sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run team-chat-read sh "$HERE/run.sh"
  exit $?
fi

# --- inside the stack: the sandbox on a work network of its own, as docs/engine-probes/library-writes/plugin.sh starts it --
NAME=${ENGINE_CONTAINER%-engine}
WORK_NET=$NAME-work
SANDBOX=$NAME-sandbox
keys=$(mktemp -d)
docker run --rm -u 0 -v "$keys:/keys" --entrypoint ssh-keygen "$SANDBOX_IMAGE" -q -t ed25519 -N '' -C team-chat-read-probe -f /keys/id_ed25519
docker run --rm -u 0 -v "$keys:/keys" --entrypoint chmod "$SANDBOX_IMAGE" 644 /keys/id_ed25519 /keys/id_ed25519.pub
docker network create --internal "$WORK_NET" >/dev/null
cleanup_sandbox() { docker rm -f "$SANDBOX" >/dev/null 2>&1 || true; docker network disconnect "$WORK_NET" "$ENGINE_CONTAINER" >/dev/null 2>&1 || true; docker network rm "$WORK_NET" >/dev/null 2>&1 || true; }
if [ "${KEEP:-0}" != 1 ]; then trap cleanup_sandbox EXIT; fi
docker run -d --name "$SANDBOX" --network "$WORK_NET" --network-alias sandbox --cap-drop ALL --security-opt no-new-privileges:true \
  --read-only --tmpfs /tmp:size=1g,mode=1777 --tmpfs /var/tmp:size=256m,mode=1777 -v "$WORK:/work" -v /home/pn \
  -e SSH_AUTHORIZED_KEY="$(cat "$keys/id_ed25519.pub")" "$SANDBOX_IMAGE" >/dev/null
docker network connect "$WORK_NET" "$ENGINE_CONTAINER"
docker exec -u 10000 "$ENGINE_CONTAINER" mkdir -p /opt/data/ssh
docker cp "$keys/id_ed25519" "$ENGINE_CONTAINER:/opt/data/ssh/id_ed25519"
docker exec -u 0 "$ENGINE_CONTAINER" sh -c 'chown -R 10000:10000 /opt/data/ssh && chmod 700 /opt/data/ssh && chmod 600 /opt/data/ssh/id_ed25519'
rm -rf "$keys"
# At most two minutes for the sandbox's sshd: a sandbox that exits first fails the probe with its logs.
tries=120
until docker exec "$SANDBOX" python3 -c "import socket; socket.create_connection(('127.0.0.1',2222),3).close()" 2>/dev/null; do
  tries=$((tries - 1))
  [ "$tries" -gt 0 ] || { echo "the sandbox's ssh did not open in time" >&2; docker logs "$SANDBOX" 2>&1 | tail -40 >&2; exit 1; }
  sleep 1
done
SANDBOX_CONTAINER=$SANDBOX node "$HERE/probe.mjs"
