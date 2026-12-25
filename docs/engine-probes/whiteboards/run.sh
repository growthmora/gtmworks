#!/bin/sh
# The probe of #5051: an Agent draws and changes a whiteboard for the person whose message it answers, on a throwaway Engine of the
# pinned image with gtmworks's plugin mounted as an install mounts it, and with this checkout's own app, worker and local database
# behind it, so nothing between the chat and the board is stood in for but the model. It prints the answers of
# docs/engine-probes/whiteboards.md, exits non-zero when one is not as recorded, and removes the Engine and stops the app. About
# four minutes. The local app must not run (`npm run cloud:down`).
#
#   sh docs/engine-probes/whiteboards/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/whiteboards/run.sh   leave both up; the app's log is $STACK_STATE/whiteboards-app.log
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=whiteboards
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
# The Engine calls the app at its network's own gateway, which is this host.
export STACK_SUBNET=${STACK_SUBNET:-172.29.77}
# The work folder, which an Engine only reads, with a picture the main Agent made in its own part of it.
WORK=$(mktemp -d); chmod 755 "$WORK"; MADE="$WORK/co-10000000000000000000000000000001"; mkdir "$MADE"
echo iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC | base64 -d > "$MADE/logo.png"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$WORK:/opt/data/work:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch
GTMWORKS_APP_ADDRESS=http://$STACK_SUBNET.1:3000"
cd "$REPO"
if curl -fsS -o /dev/null http://127.0.0.1:3000/sign-in 2>/dev/null; then echo 'an app answers on port 3000: stop it first (npm run cloud:down)' >&2; exit 1; fi
KEEP=1 sh "$STACK" up "$NAME"
APP=
stop() {
  [ -z "$APP" ] || { kill -TERM -- "-$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true; }
  sh "$STACK" down "$NAME"
  rm -r "$WORK"
}
[ "${PROBE_KEEP:-0}" = 1 ] || trap stop EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
bash scripts/local-db.sh > "$STATE/$NAME-db.log" 2>&1 || { tail -n 30 "$STATE/$NAME-db.log" >&2; exit 1; }
# Each seeded Company's Engine is this one, as an install's record names it (scripts/local-db.sh does the same for the fake).
ENGINE_ADDRESS="$ENGINE_RUN" WEBHOOK_ENCRYPTION_KEY=${WEBHOOK_ENCRYPTION_KEY:-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=} node scripts/local-engine-sql.mjs \
  | docker exec -i supabase_db_repo psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q
BUNDLED_HERMES_URL="$ENGINE_RUN" HERMES_API_KEY="$ENGINE_KEY" WORKER_SELF_HOSTED=true setsid bash scripts/web.sh > "$STATE/$NAME-app.log" 2>&1 < /dev/null &
APP=$!
i=0
until curl -fsS -o /dev/null http://127.0.0.1:3000/sign-in 2>/dev/null; do
  i=$((i + 1)); [ "$i" -lt 120 ] && kill -0 "$APP" 2>/dev/null || { tail -n 30 "$STATE/$NAME-app.log" >&2; exit 1; }
  sleep 1
done
node "$HERE/probe.mjs"
