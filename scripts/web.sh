#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# LANE=n (n > 0) serves browser test lane n (tests/lane.mjs, #69): its own stack (scripts/local-db.sh) on port 3000+n,
# from the build lane 0 made just before it.
lane=${LANE:-0}
[[ $lane =~ ^[0-6]$ ]] || { echo 'LANE must be 0 to 6' >&2; exit 2; }
port=$((3000 + lane))
# GTMWORKS_LANE_GATEWAY=true (the browser suite, playwright.config.ts, #3789, ADR 0071): the lane's address is the install's
# own gateway (scripts/lane-gateway.mjs), and the web server listens behind it on 3100+n (tests/lane.mjs webPortOf), as an
# install's gateway publishes 127.0.0.1:3000 in front of `web`. APP_ORIGIN stays the lane's address, the gateway's.
# The gateway reaches the lane's Supabase as an install's does (#3791), but the browser and the web server still call the
# stack's own address: its Auth signs tokens naming that address as their issuer, which a page holds a session to
# (lib/session-token.mjs), so they move onto the gateway with an issuer of the lane's address (#3814).
gateway=false
if [[ ${GTMWORKS_LANE_GATEWAY:-} == true && ${1:-dev} == production ]]; then gateway=true; fi
web_port=$port
if [[ $gateway == true ]]; then web_port=$((3100 + lane)); fi
if [[ $lane != 0 ]]; then export SUPABASE_WORKDIR="$PWD/supabase/.temp/lanes/$lane"; fi
# Local-only credentials supplied by the local Supabase stack.
status=$(npx supabase status -o env)
export NEXT_PUBLIC_SUPABASE_URL=$(printf '%s\n' "$status" | sed -n 's/^API_URL="\(.*\)"$/\1/p')
export NEXT_PUBLIC_SUPABASE_ANON_KEY=$(printf '%s\n' "$status" | sed -n 's/^ANON_KEY="\(.*\)"$/\1/p')
export SUPABASE_SERVICE_ROLE_KEY=$(printf '%s\n' "$status" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')
export WEBHOOK_ENCRYPTION_KEY=${WEBHOOK_ENCRYPTION_KEY:-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=}
export APP_ORIGIN=${APP_ORIGIN:-http://127.0.0.1:$port}
# First run opens only with the setup code (issue #50); a local run without one gets a fresh code and its link.
if [[ -z "${SETUP_CODE:-}" ]]; then
 export SETUP_CODE=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')
 echo "Local setup link: $APP_ORIGIN/first-run#code=$SETUP_CODE"
fi
# Production e2e uses the local stack while retaining the production settings guard. Links are built on APP_ORIGIN, so it
# is the address the browser uses; the guard accepts a plain-http loopback origin only in the local install's shape.
if [[ "${1:-dev}" == "production" || "${1:-dev}" == "build" ]]; then
 export APP_ORIGIN=http://127.0.0.1:$port GTMWORKS_SELF_HOSTED=true SUPABASE_PUBLIC_URL="$NEXT_PUBLIC_SUPABASE_URL"
fi
# `web.sh build` only builds, with the same settings, so CI can build while other checks run (ci.sh integration).
if [[ "${1:-dev}" == "build" ]]; then exec npm run build; fi
# The bundled Hermes is the only Hermes (#342): a lane's app and worker are given its address and key, where a browser
# spec starts its fake Hermes (tests/lane.mjs hermesHostOf). The worker keeps no profiles here, as a hosted one keeps none,
# so a browser spec writes the profiles it needs; WORKER_SELF_HOSTED=true makes it a self-hosted install's worker, which
# makes each Company's own profile in that Engine (scripts/cloud-up.sh, #925).
export BUNDLED_HERMES_URL=${BUNDLED_HERMES_URL:-http://127.0.0.$((110 + lane)):8642} HERMES_API_KEY=${HERMES_API_KEY:-test-only-key}
# Update ready (#442): a lane's app is an old release that reads the newest one from its own address
# (tests/lane.mjs updateHostOf), where nothing answers unless a spec starts its fake there, so nothing shows.
export GTMWORKS_VERSION=${GTMWORKS_VERSION:-0.0.1} GTMWORKS_UPDATE_SOURCE=${GTMWORKS_UPDATE_SOURCE:-http://127.0.0.$((120 + lane)):8643}
# The Plan board Add-on (#1366, ADR 0045) runs beside the app as an install runs its container: on an address of the
# lane's own (tests/lane.mjs planBoardHostOf) that only the app's gate calls, with a gate key the two alone hold.
export PLAN_BOARD_ADDRESS=${PLAN_BOARD_ADDRESS:-http://127.0.0.$((130 + lane)):8644}
export PLAN_BOARD_KEY=${PLAN_BOARD_KEY:-$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')}
# Its photo library (#1382): the browser suite gives the app a key and its lane's fake library's address
# (playwright.config.ts, tests/lane.mjs photosHostOf); a local run has neither, so no photo is offered, as on an install
# whose owner set none, and a key set by hand reaches the library itself.
plan_board_url=${PLAN_BOARD_ADDRESS#http://}
# Its email (#1396): the browser suite gives the Add-on its lane's local SMTP catcher as the sending service and the app a
# receiving domain and secret (playwright.config.ts, tests/lane.mjs mailHostOf); a local run has none, so no email is
# offered, as on an install whose owner set none. The Add-on sends what is due every 2 seconds, and links to the app.
# Its data is its own schema of the lane's database, reached by its own role (#1367, scripts/local-db.sh); unless the
# address is given, its host and port are the stack's own, from the status above, where supabase/config.toml sets them.
plan_board_database=${PLAN_BOARD_DATABASE_URL:-}
if [[ -z $plan_board_database ]]; then
 db_authority=$(printf '%s\n' "$status" | sed -n 's|^DB_URL="[^@]*@\([^/]*\)/.*"$|\1|p')
 [[ -n $db_authority ]] || { echo 'supabase status printed no DB_URL: the Plan board cannot reach the database' >&2; exit 1; }
 plan_board_database=postgresql://plan_board:plan-board-local@$db_authority/postgres
fi
# A stack that does not come up stops here, with one line naming what did not and where (#2555): a server left from an
# earlier run holds the Add-on's port, the new one dies on it, and the old one answers every request it is not meant for,
# so a browser run would go on against an app whose Add-on routes all answer 503. GTMWORKS_START_WAIT_SECONDS bounds the wait.
start_wait=${GTMWORKS_START_WAIT_SECONDS:-10}
plan_board_host=${plan_board_url%:*}
plan_board_port=${plan_board_url##*:}
answers() { (exec 3<>"/dev/tcp/$1/$2") 2>/dev/null; }
# Whether what answers there is this Add-on: it tells its contract to the gate's key alone, as the app's gate asks it
# (lib/plan-board-contract.mjs). Another program can take the port while the Add-on is still starting, and its answer
# started the app without its Add-on (#5577).
plan_board_answers() {
 answers "$plan_board_host" "$plan_board_port" && node --input-type=module -e '
  import { sameContract } from "./lib/plan-board-contract.mjs";
  const fetching = (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(1000) });
  process.exit(await sameContract({ origin: process.env.PLAN_BOARD_ADDRESS, key: process.env.PLAN_BOARD_KEY }, { fetching }) ? 0 : 1);'
}
# The PID that listens on the Add-on's address, as ` (held by PID n)`, when `ss` or `lsof` can name it: the lanes' Add-ons
# share a port on addresses of their own, so only a listener bound to this address or to every address counts (a PID of
# another lane's is never named, #2555).
holder() {
 local pid
 pid=$(ss -ltnpH "sport = :$2" 2>/dev/null | awk -v want="$1:$2" -v port=":$2" '$4 == want || $4 == "0.0.0.0" port || $4 == "*" port || $4 == "[::]" port { if (match($0, /pid=[0-9]+/)) { print substr($0, RSTART + 4, RLENGTH - 4); exit } }') || true
 [[ -n $pid ]] || pid=$(lsof -nP -iTCP:"$2" -sTCP:LISTEN -Fpn 2>/dev/null | awk -v want="$1:$2" -v port=":$2" '/^p/ { owner = substr($0, 2) } /^n/ { at = substr($0, 2); if (at == want || at == "*" port || at == "0.0.0.0" port || at == "[::]" port) { print owner; exit } }') || true
 if [[ -n $pid ]]; then printf ' (held by PID %s)' "$pid"; fi
}
worker_failed() { echo 'the worker did not start (worker/index.mjs exited)' >&2; exit 1; }
plan_board_failed() { echo "the Plan board Add-on did not start on $PLAN_BOARD_ADDRESS$(holder "$plan_board_host" "$plan_board_port")" >&2; exit 1; }
if answers "$plan_board_host" "$plan_board_port"; then plan_board_failed; fi
PLAN_BOARD_DISORDER_SPEC="$PWD/supabase/.temp/lanes/$lane/seeded-for" PLAN_BOARD_REMIND_SECONDS=2 PLAN_BOARD_MAIL_SECONDS=2 PLAN_BOARD_AUTOMATE_SECONDS=1 PLAN_BOARD_ORIGIN=${PLAN_BOARD_ORIGIN:-$APP_ORIGIN} PLAN_BOARD_DATABASE_URL=$plan_board_database HOST=$plan_board_host PORT=$plan_board_port node addons/plan-board/server.mjs &
plan_board_pid=$!
GTMWORKS_SELF_HOSTED=${WORKER_SELF_HOSTED:-} node worker/index.mjs &
worker_pid=$!
trap 'kill "$worker_pid" "$plan_board_pid" 2>/dev/null || true' EXIT INT TERM
# The Add-on answers on its address while its own process lives (a dead one has left the port to whoever else holds it),
# and the worker's process is still alive, before the web server starts. SECONDS bounds the wait,
# as one ask can take a second; it counts whole seconds of the clock, so `<=` never waits less than the bound.
SECONDS=0
until plan_board_answers; do
 kill -0 "$worker_pid" 2>/dev/null || worker_failed
 kill -0 "$plan_board_pid" 2>/dev/null && ((SECONDS <= start_wait)) || plan_board_failed
 sleep 0.1
done
kill -0 "$plan_board_pid" 2>/dev/null || plan_board_failed
kill -0 "$worker_pid" 2>/dev/null || worker_failed
if [[ "${1:-dev}" == "production" ]]; then
 # The build fetches the Google fonts (app/layout.tsx), so a browser test run builds without its offline guard, which
 # then covers the worker and the server (playwright.config.ts).
 if [[ $lane == 0 && "${GTMWORKS_WEB_PREBUILT:-}" != true ]]; then NODE_OPTIONS=${GTMWORKS_BUILD_NODE_OPTIONS-${NODE_OPTIONS:-}} npm run build; fi
 # gtmworks's own web server serves the build and carries the Screen's live stream (scripts/web-server.mjs, ADR 0060).
 if [[ $gateway == true ]]; then
  # The browser and the web server reach Supabase at the lane's address, through the gateway's /auth/v1, /rest/v1 and
  # /storage/v1 (#3791, #3814), as an install's do (docker-compose.install.yml): the lane's Auth names that address as its
  # tokens' issuer (scripts/local-db.sh, GTMWORKS_LANE_GATEWAY=true). The worker and the Plan board, started before the
  # gateway, keep the stack's own address.
  NEXT_PUBLIC_SUPABASE_URL=$APP_ORIGIN SUPABASE_PUBLIC_URL=$APP_ORIGIN PORT=$web_port node scripts/web-server.mjs &
  web_pid=$!
  node scripts/lane-gateway.mjs "$lane" "$port" "$web_port" "$web_pid" &
  gateway_pid=$!
  # The gateway removes its containers when stopped: the script waits for that before it ends.
  trap 'kill "$worker_pid" "$plan_board_pid" "$web_pid" "$gateway_pid" 2>/dev/null || true; wait "$gateway_pid" 2>/dev/null || true' EXIT
  trap 'exit 143' TERM
  trap 'exit 130' INT
  # The script ends with the first of the two to end: a gateway that did not start (its port held) ends the lane.
  wait -n "$web_pid" "$gateway_pid"
 else
  PORT=$port node scripts/web-server.mjs
 fi
else
 PORT=$port node scripts/web-server.mjs --dev
fi
