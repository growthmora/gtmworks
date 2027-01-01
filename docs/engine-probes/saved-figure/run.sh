#!/bin/sh
# The probe of #5940: prints docs/engine-probes/saved-figure.md's answers again. The pinned Engine with this folder's plugin; a
# throwaway Odoo 19 behind the real `mcp-server-odoo` the Odoo card runs, started here over HTTP and given to one Agent under
# a Company's own name for it, which no allowlist holds; and the app-life probe's vendor as an App signed in to with OAuth.
# Needs Docker, uv and Node. About five minutes; it removes everything it made.
#
#   sh docs/engine-probes/saved-figure/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/saved-figure/run.sh     leave it all up
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=${PROBE_NAME:-saved-figure}
STACK="$REPO/docs/engine-probes/engine-stack/stack.sh"
# The version the card runs, read from the card and never written here.
SERVER=$(sed -n "s/.*'\(mcp-server-odoo==[^']*\)'.*/\1/p" "$REPO/lib/app-catalogue.mjs" | head -1)
ODOO_PORT=${ODOO_PORT:-18169}
WORK=$(mktemp -d)
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$HERE/plugin:/opt/hermes/plugins/savedfigure:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
clear_up() {
  [ ! -f "$WORK/server.pid" ] || kill "$(cat "$WORK/server.pid")" 2>/dev/null || true
  docker rm -f -v "$NAME-odoo-web" "$NAME-odoo-db" >/dev/null 2>&1 || true
  docker network rm "$NAME-odoo" >/dev/null 2>&1 || true
  sh "$STACK" down "$NAME" || true
  rm -rf "$WORK"
}
KEEP=1 sh "$STACK" up "$NAME"
[ "${PROBE_KEEP:-0}" = 1 ] || trap clear_up EXIT
trap 'exit 1' INT TERM
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
set -a; . "$STATE/$NAME.env"; set +a
SUBNET=$(docker network inspect -f '{{(index .IPAM.Config 0).Subnet}}' "$ENGINE_NETWORK" | sed 's/\.0\/24$//')

docker network create "$NAME-odoo" >/dev/null
docker run -d --name "$NAME-odoo-db" --network "$NAME-odoo" -e POSTGRES_USER=odoo -e POSTGRES_PASSWORD=odoo -e POSTGRES_DB=postgres mirror.gcr.io/library/postgres:16 >/dev/null
until docker exec "$NAME-odoo-db" pg_isready -h 127.0.0.1 -U odoo >/dev/null 2>&1; do sleep 1; done
docker run -d --name "$NAME-odoo-web" --network "$NAME-odoo" -p "127.0.0.1:$ODOO_PORT:8069" -e HOST="$NAME-odoo-db" -e USER=odoo -e PASSWORD=odoo \
  mirror.gcr.io/library/odoo:19 odoo -d lab -i crm --without-demo=all >/dev/null
tries=0
until curl -fsS --noproxy '*' -o /dev/null "http://127.0.0.1:$ODOO_PORT/web/login?db=lab" 2>/dev/null; do
  tries=$((tries + 1)); [ "$tries" -lt 150 ] || { docker logs "$NAME-odoo-web" 2>&1 | tail -20 >&2; exit 1; }; sleep 2
done
export ODOO_SHELL="docker exec -i $NAME-odoo-web odoo shell -d lab --db_host $NAME-odoo-db --db_user odoo --db_password odoo --no-http"
$ODOO_SHELL < "$HERE/seed.py" > "$WORK/seed.log" 2>&1
KEY=$(sed -n 's/^KEY //p' "$WORK/seed.log"); [ -n "$KEY" ] || { tail -20 "$WORK/seed.log" >&2; exit 1; }
# The server the card runs, at the address this machine has on the Engine's own network, which has no way out.
export SHOP_ADDRESS="http://$SUBNET.1:9124/mcp" SERVER_PID_FILE="$WORK/server.pid"
env NO_PROXY=127.0.0.1 ODOO_URL="http://127.0.0.1:$ODOO_PORT" ODOO_DB=lab ODOO_API_KEY="$KEY" ODOO_YOLO=true ODOO_RPC_TRANSPORT=json2 \
  ODOO_MCP_TRANSPORT=streamable-http ODOO_MCP_HOST="$SUBNET.1" ODOO_MCP_PORT=9124 ODOO_MCP_ALLOWED_HOSTS="$SUBNET.1:9124" uvx "$SERVER" > "$WORK/server.log" 2>&1 &
echo $! > "$SERVER_PID_FILE"
export VENDOR_ADDRESS=http://$SUBNET.30:9123 ACCESS_TTL=600
docker run -d --name "probe-$NAME-vendor" --network "$ENGINE_NETWORK" --ip "$SUBNET.30" -e VENDOR_PUBLIC="$VENDOR_ADDRESS" -e ACCESS_TTL \
  -v "$HERE/../app-life/vendor.mjs:/vendor.mjs:ro" node:22.14.0-alpine3.21 node /vendor.mjs >/dev/null
cd "$REPO"
echo "$SERVER over $(docker exec "$NAME-odoo-web" odoo --version)"
node "$HERE/probe.mjs"
