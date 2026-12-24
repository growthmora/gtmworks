#!/bin/sh
# The probe of an Engine's data across a pin bump, both ways (#4864): an Engine of the release before holds a private
# Conversation, a Run's session, an Agent with changed settings, a Routine, a board Task, two ChatGPT accounts in a set order
# with one off, and an App signed in to by OAuth. The installer's own functions (scripts/install.sh keep_engine_data,
# engine_data_back) keep its data; the new release starts on it with this checkout's files, everything reads back as it was and
# the Conversation goes on; more is written; then that Engine is taken for one that did not come up, the data goes back, and
# the release before starts on it with its own files, reads the same and goes on with the Conversation from before. Real images,
# a fake model and a stand-in vendor, no route out. About five minutes; it exits non-zero when something is not as it was.
#
#   sh docs/engine-probes/engine-update/run.sh [<commit whose template pins the release before>]
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
# The last commit of main before the pin moved from v0.23.0.
BEFORE_COMMIT=${1:-9ac5b39}
WORK=$(mktemp -d "${TMPDIR:-/tmp}/engine-update.XXXXXX")
NAME=engine-update
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
finish() { sh "$REPO/docs/engine-probes/engine-stack/stack.sh" down "$NAME" > /dev/null 2>&1 || true; docker volume rm -f "probe-$NAME-data_before" > /dev/null 2>&1 || true; rm -rf "$WORK"; }
trap finish EXIT
trap 'exit 130' INT TERM
mkdir "$WORK/before"
git -C "$REPO" archive "$BEFORE_COMMIT" scripts lib docs/engine-probes/engine-stack package.json | tar -xf - -C "$WORK/before"
cp "$REPO/docs/engine-probes/app-reload/server.py" "$WORK/server.py"
# Each release's files as its own template mounts them.
mounts() {
  node "$1/lib/engine/plugin-package-write.mjs" write "$1/lib/engine/gtmworks-plugin" "$WORK/plugin-$2" > /dev/null
  echo "$WORK/plugin-$2:/opt/hermes/plugins/gtmworks:ro"
  sed -n 's#^ *- \./\(engine-[a-z-]*\.\(yml\|env\|sh\)\):\(/etc/hermes/[^:]*\|/etc/cont-init\.d/[^:]*\):ro$#'"$1"'/scripts/\1:\3:ro#p' "$1/scripts/engine-template.yml" | grep -v listener-address
  echo "$WORK/server.py:/opt/probe/server.py:ro"
}
chmod 755 "$WORK"
mounts "$WORK/before" before > "$WORK/mounts-before"
mounts "$REPO" now > "$WORK/mounts-now"
chmod -R a+rX "$WORK"
image_of() { sed -n 's/^    image: \(nousresearch[^ ]*\)$/\1/p' "$1/scripts/engine-template.yml" | head -n 1; }
ENVS="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch
CODEX_HOME=/opt/data/imported/codex"
KEEP=1 STACK_MOUNTS=$(cat "$WORK/mounts-before") STACK_ENV=$ENVS sh "$WORK/before/docs/engine-probes/engine-stack/stack.sh" up "$NAME"
set -a; . "$STATE/$NAME.env"; set +a
IP=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$ENGINE_CONTAINER")
export VENDOR_ADDRESS="http://${IP%.*}.30:9123" ACCESS_TTL=20
docker run -d --name "probe-$NAME-vendor" --network "$ENGINE_NETWORK" --ip "${IP%.*}.30" -e VENDOR_PUBLIC="$VENDOR_ADDRESS" -e ACCESS_TTL \
  -v "$REPO/docs/engine-probes/app-life/vendor.mjs:/vendor.mjs:ro" node:22.14.0-alpine3.21 node /vendor.mjs > /dev/null
# The Engine made again on the same volume, address and key, from another release's image and files.
start() {
  docker rm -f "$ENGINE_CONTAINER" > /dev/null
  image=$1
  flags=$(sed 's/^/-v /' "$2" | tr '\n' ' ')
  # shellcheck disable=SC2086 # one flag and one mount a word; no path here holds a space
  docker run -d --name "$ENGINE_CONTAINER" --network "$ENGINE_NETWORK" --ip "$IP" -v "$ENGINE_VOLUME:/opt/data" \
    -e API_SERVER_PORT=8642 -e "API_SERVER_HOST=$IP" -e "API_SERVER_KEY=$ENGINE_KEY" -e HERMES_DASHBOARD=1 -e "HERMES_DASHBOARD_HOST=$IP" \
    -e "HERMES_DASHBOARD_SESSION_TOKEN=$ENGINE_KEY" -e "HERMES_DASHBOARD_PUBLIC_URL=$ENGINE_MANAGE" -e HERMES_WRITE_SAFE_ROOT=/work \
    --env-file "$WORK/envs" $flags "$image" sh -ec 'exec hermes gateway run' > /dev/null
  export ENGINE_IMAGE="$image"
}
printf '%s\n' "$ENVS" > "$WORK/envs"
# The installer's functions, as they stand, over a folder that names this Engine as an install's does.
installer() {
  (
    cd "$WORK/install"
    engine_template=scripts/engine-template.yml operation=update node_image=$(sed -n 's/^node_image=//p' "$REPO/scripts/install.sh" | head -n 1)
    for name in template_image engine_template_before engine_folder engine_line engine_template_of note_stopped engine_data_before keep_engine_data stopped_for_data engine_data_back drop_engine_data_before; do
      eval "$(sed -n "/^$name() {.*}\$/p; /^$name() {\$/,/^}/p" "$REPO/scripts/install.sh")"
    done
    engine_project() { printf '%s' "$ENGINE_CONTAINER"; }
    "$@"
  )
}
mkdir -p "$WORK/install/scripts" "$WORK/install/.engines/probe"
cp "$REPO/scripts/engine-template.yml" "$WORK/install/scripts/"
printf 'ENGINE_VOLUME=%s\n' "$ENGINE_VOLUME" > "$WORK/install/.engines/probe/.env"
cd "$REPO"
export SAVED="$WORK/before.json"
echo "--- 1. $(image_of "$WORK/before"), given its data"
node "$HERE/probe.mjs" seed
echo "--- 2. $(image_of "$REPO") on that data"
installer keep_engine_data probe
start "$(image_of "$REPO")" "$WORK/mounts-now"
node "$HERE/probe.mjs" forward
echo "--- 3. it is taken for one that did not come up: the data goes back, and $(image_of "$WORK/before") starts on it"
cp "$WORK/before/scripts/engine-template.yml" "$WORK/install/scripts/"
installer engine_data_back probe
start "$(image_of "$WORK/before")" "$WORK/mounts-before"
node "$HERE/probe.mjs" back
installer drop_engine_data_before probe
if docker volume inspect "${ENGINE_VOLUME}_before" > /dev/null 2>&1; then echo 'the copy of the data is still there' >&2; exit 1; fi
echo 'the copy is gone; every answer is as it was'
