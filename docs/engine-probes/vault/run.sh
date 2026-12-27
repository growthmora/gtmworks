#!/bin/sh
# Probe of #5402: the Company's saved sign-ins, filled on an Agent's Screen by Hermes's own `browser_vault`. Prints
# docs/engine-probes/vault.md's answers again on a throwaway Engine of the pinned image with a Work sandbox, then removes
# both. The Engine runs as an install runs it: this release's managed configuration (scripts/engine-managed.yml, its .env) and
# gtmworks's plugin, each mounted where scripts/engine-template.yml mounts it, and the install's own sandbox image
# (sandbox/Dockerfile), built first when it is not here, with the Agent's browser on its Screen. The sites it signs in to are
# site.mjs, on the sandbox's own network. About five minutes once the image is built: Hermes's own limit on a box
# nobody answers, three minutes, is waited for whole.
#
#   sh docs/engine-probes/vault/run.sh
#   KEEP=1 sh docs/engine-probes/vault/run.sh   leave the stack up afterwards (stack.sh down vault)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
WORK=probe-vault-work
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
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$WORK:/opt/data/work:ro"
  export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
  cd "$REPO"
  sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run vault sh "$HERE/run.sh"
  exit $?
fi

# --- inside the stack: the sandbox on a work network of its own, as docs/engine-probes/team-chat-file-read/run.sh starts it --
NAME=${ENGINE_CONTAINER%-engine}
WORK_NET=$NAME-work
SANDBOX=$NAME-sandbox
keys=$(mktemp -d)
docker run --rm -u 0 -v "$keys:/keys" --entrypoint ssh-keygen "$SANDBOX_IMAGE" -q -t ed25519 -N '' -C vault-probe -f /keys/id_ed25519
docker run --rm -u 0 -v "$keys:/keys" --entrypoint chmod "$SANDBOX_IMAGE" 644 /keys/id_ed25519 /keys/id_ed25519.pub
docker network create --internal "$WORK_NET" >/dev/null
cleanup_sandbox() { docker rm -f "$SANDBOX" "$NAME-sites" >/dev/null 2>&1 || true; docker network disconnect "$WORK_NET" "$ENGINE_CONTAINER" >/dev/null 2>&1 || true; docker network rm "$WORK_NET" >/dev/null 2>&1 || true; }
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
SITES=$NAME-sites
docker run -d --name "$SITES" --network "$WORK_NET" --network-alias exit --network-alias shop.test --network-alias login.shop.test --network-alias other.test \
  -v "$HERE/site.mjs:/site.mjs:ro" node:22.14.0-alpine3.21 node /site.mjs >/dev/null
export SANDBOX_CONTAINER=$SANDBOX SITES_CONTAINER=$SITES
# One after the other: a Company has one Screen at a time. Both are run, whatever the first one finds.
ended=0; node "$HERE/probe.mjs" || ended=$?
echo '--- 9, 10 and 12. the box as gtmworks holds it (chats.mjs)'; node "$HERE/chats.mjs" || ended=$?
exit "$ended"
