#!/bin/sh
# Probe of #1263: prints the plugin section of docs/engine-probes/library-writes.md again on a throwaway Engine of the
# pinned image with a Work sandbox, then removes both. The Engine runs with this release's managed configuration
# (scripts/engine-managed.yml, its .env and the file-sync hook) and gtmworks's plugin (lib/engine/gtmworks-plugin), each
# mounted where scripts/engine-template.yml mounts it; the Company's work folder is a volume of its own, read-only in the
# Engine at /opt/data/work and the sandbox's own /work, as the template mounts it (#395). The sandbox is the install's
# own image (sandbox/Dockerfile), built first when it is not here. About two minutes once the image is built.
#
#   sh docs/engine-probes/library-writes/plugin.sh
#   KEEP=1 sh docs/engine-probes/library-writes/plugin.sh   leave the stack up afterwards (stack.sh down library-plugin)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
WORK=probe-library-plugin-work
if [ -z "${ENGINE_CONTAINER:-}" ]; then
  SANDBOX_IMAGE=$(sed -n 's/^ *image: ${SANDBOX_IMAGE:-\(.*\)}$/\1/p' "$REPO/scripts/engine-template.yml" | head -1)
  docker image inspect "$SANDBOX_IMAGE" >/dev/null 2>&1 || bash "$REPO/scripts/docker-build.sh" -q -t "$SANDBOX_IMAGE" "$REPO/sandbox" >/dev/null
  export SANDBOX_IMAGE
  docker volume rm "$WORK" >/dev/null 2>&1 || true
  docker volume create "$WORK" >/dev/null
  # What the sandbox would hold: one Agent's folder with a file and a folder that holds one, and a second Agent's folder
  # with its own file, all owned by the sandbox's user (pn, 1000), not the Engine's.
  docker run --rm -v "$WORK:/work" node:22.14.0-alpine3.21 sh -ec '
a=/work/ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa; b=/work/ag-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
mkdir -p "$a/brief" "$b" && echo "the brief" > "$a/brief/notes.txt" && echo seed > "$a/seed.txt" && echo theirs > "$b/secret.txt"
chown -R 1000:1000 /work'
  if [ "${KEEP:-0}" != 1 ]; then trap 'docker volume rm "$WORK" >/dev/null 2>&1 || true' EXIT; fi
  export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$WORK:/opt/data/work:ro"
  export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
  cd "$REPO"
  sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run library-plugin sh "$HERE/plugin.sh"
  exit $?
fi

# --- inside the stack: the sandbox on a work network of its own, as docs/engine-probes/engine-dashboard/run.sh starts it --
NAME=${ENGINE_CONTAINER%-engine}
WORK_NET=$NAME-work
SANDBOX=$NAME-sandbox
keys=$(mktemp -d)
docker run --rm -u 0 -v "$keys:/keys" --entrypoint ssh-keygen "$SANDBOX_IMAGE" -q -t ed25519 -N '' -C library-plugin-probe -f /keys/id_ed25519
docker run --rm -u 0 -v "$keys:/keys" --entrypoint chmod "$SANDBOX_IMAGE" 644 /keys/id_ed25519 /keys/id_ed25519.pub
docker network create --internal "$WORK_NET" >/dev/null
docker run -d --name "$SANDBOX" --network "$WORK_NET" --network-alias sandbox --cap-drop ALL --security-opt no-new-privileges:true \
  --read-only --tmpfs /tmp:size=1g,mode=1777 --tmpfs /var/tmp:size=256m,mode=1777 -v "$WORK:/work" -v /home/pn \
  -e SSH_AUTHORIZED_KEY="$(cat "$keys/id_ed25519.pub")" "$SANDBOX_IMAGE" >/dev/null
docker network connect "$WORK_NET" "$ENGINE_CONTAINER"
docker exec -u 10000 "$ENGINE_CONTAINER" mkdir -p /opt/data/ssh
docker cp "$keys/id_ed25519" "$ENGINE_CONTAINER:/opt/data/ssh/id_ed25519"
docker exec -u 0 "$ENGINE_CONTAINER" sh -c 'chown -R 10000:10000 /opt/data/ssh && chmod 700 /opt/data/ssh && chmod 600 /opt/data/ssh/id_ed25519'
rm -rf "$keys"
until docker exec "$SANDBOX" python3 -c "import socket; socket.create_connection(('127.0.0.1',2222),3).close()" 2>/dev/null; do sleep 1; done
SANDBOX_CONTAINER=$SANDBOX node "$HERE/plugin.mjs"
