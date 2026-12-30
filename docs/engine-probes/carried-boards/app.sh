#!/bin/sh
# The second probe of #5173: a message that names no board is answered from the board open beside its chat, for each of the three
# kinds. A throwaway Engine of the pinned image runs gtmworks's plugin, with this checkout's own app, worker, Plan board and local
# database behind it. Only the model is stood in for: it takes the board's id from the message's own lines ($BESIDE,
# docs/engine-probes/engine-stack/fake-model.mjs), so this says the lines are enough for the tools, not what a real model chooses.
# It prints the answers of docs/engine-probes/carried-boards.md, exits non-zero when one is not as recorded, and removes the Engine and
# stops the app. About four minutes. The local app must not run (`npm run cloud:down`).
#
#   sh docs/engine-probes/carried-boards/app.sh
#   PROBE_KEEP=1 sh docs/engine-probes/carried-boards/app.sh   leave both up; the app's log is $STACK_STATE/carried-boards-app.log
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=carried-boards-app
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
# The Engine calls the app at its network's own gateway, which is this host.
export STACK_SUBNET=${STACK_SUBNET:-172.29.78}
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch
GTMWORKS_APP_ADDRESS=http://$STACK_SUBNET.1:3000"
cd "$REPO"
if curl -fsS -o /dev/null http://127.0.0.1:3000/sign-in 2>/dev/null; then echo 'an app answers on port 3000: stop it first (npm run cloud:down)' >&2; exit 1; fi
KEEP=1 sh "$STACK" up "$NAME"
APP=
stop() {
  [ -z "$APP" ] || { kill -TERM "-$APP" 2>/dev/null || true; wait "$APP" 2>/dev/null || true; }
  sh "$STACK" down "$NAME"
}
[ "${PROBE_KEEP:-0}" = 1 ] || trap stop EXIT INT TERM
set -a; . "$STATE/$NAME.env"; set +a
bash scripts/local-db.sh > "$STATE/$NAME-db.log" 2>&1 || { tail -n 30 "$STATE/$NAME-db.log" >&2; exit 1; }
# Each seeded Company's Engine is this one, as an install's record names it (scripts/local-db.sh does the same for the fake).
ENGINE_ADDRESS="$ENGINE_RUN" WEBHOOK_ENCRYPTION_KEY=${WEBHOOK_ENCRYPTION_KEY:-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=} node scripts/local-engine-sql.mjs \
  | docker exec -i supabase_db_repo psql -X -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -q
BUNDLED_HERMES_URL="$ENGINE_RUN" HERMES_API_KEY="$ENGINE_KEY" WORKER_SELF_HOSTED=true setsid bash scripts/web.sh > "$STATE/$NAME.log" 2>&1 < /dev/null &
APP=$!
i=0
until curl -fsS -o /dev/null http://127.0.0.1:3000/sign-in 2>/dev/null; do
  i=$((i + 1)); [ "$i" -lt 120 ] && kill -0 "$APP" 2>/dev/null || { tail -n 30 "$STATE/$NAME.log" >&2; exit 1; }
  sleep 1
done
node "$HERE/app.mjs"
