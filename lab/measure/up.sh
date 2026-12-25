#!/bin/bash
# A clean start for the walk: a fresh local database, the measured Engine (engine.mjs), the production build of the
# repository given and the demo Company in it. Build first: bash scripts/web.sh build
#   bash lab/measure/up.sh <repository>        ONLY=web keeps the data and starts the app again (after a new build)
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); cd "${1:-.}"
state=/tmp/gtmworks-cloud; mkdir -p "$state"
stop() { [[ -s $state/$1.pid ]] || return 0; local pid; pid=$(cat "$state/$1.pid"); kill -TERM -- "-$pid" 2> /dev/null || kill -TERM "$pid" 2> /dev/null || true
 for _ in $(seq 1 30); do kill -0 "$pid" 2> /dev/null || break; sleep 0.3; done; rm -f "$state/$1.pid"; }
stop web
if [[ ${ONLY:-} != web ]]; then
 stop hermes
 bash scripts/local-db.sh > "$state/db.log" 2>&1 || { tail -20 "$state/db.log" >&2; exit 1; }
 (umask 077; node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))' > "$state/setup-code")
 setsid nohup node "$here/engine.mjs" "$PWD" > "$state/hermes.log" 2>&1 < /dev/null & echo $! > "$state/hermes.pid"
fi
GTMWORKS_WEB_PREBUILT=true SETUP_CODE=$(cat "$state/setup-code") WORKER_SELF_HOSTED=true setsid nohup bash scripts/web.sh production > "$state/web.log" 2>&1 < /dev/null & echo $! > "$state/web.pid"
for _ in $(seq 1 120); do curl -fsS -o /dev/null http://127.0.0.1:3000/sign-in 2> /dev/null && break; sleep 0.5; done
curl -fsS -o /dev/null http://127.0.0.1:3000/sign-in
[[ ${ONLY:-} == web ]] || npm run -s demo:seed | tail -3
