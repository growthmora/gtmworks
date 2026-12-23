#!/bin/sh
# The probe of #4199: gtmworks's sales.py over the server the Odoo card runs and a throwaway Odoo 19 with 250 orders in one
# week, then removes both. Needs Docker, uv and Python. About a minute and a half, once the images are here.
#
#   sh docs/engine-probes/app-read/odoo/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
# The version the card runs, read from the card (lib/app-catalogue.mjs) and never written here.
SERVER=$(sed -n "s/.*'\(mcp-server-odoo==[^']*\)'.*/\1/p" "$REPO/lib/app-catalogue.mjs" | head -1)
NAME=probe-odoo-$$
PORT=${ODOO_PORT:-18069}
WORK=$(mktemp -d)
clear_up() { docker rm -f -v "$NAME-web" "$NAME-db" >/dev/null 2>&1 || true; docker network rm "$NAME" >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap clear_up EXIT
trap 'exit 1' INT TERM
docker network create "$NAME" >/dev/null
docker run -d --name "$NAME-db" --network "$NAME" -e POSTGRES_USER=odoo -e POSTGRES_PASSWORD=odoo -e POSTGRES_DB=postgres mirror.gcr.io/library/postgres:16 >/dev/null
until docker exec "$NAME-db" pg_isready -h 127.0.0.1 -U odoo >/dev/null 2>&1; do sleep 1; done
docker run -d --name "$NAME-web" --network "$NAME" -p "127.0.0.1:$PORT:8069" -e HOST="$NAME-db" -e USER=odoo -e PASSWORD=odoo \
  mirror.gcr.io/library/odoo:19 odoo -d lab -i sale_management,crm,account --without-demo=all >/dev/null
# Odoo answers this address once its database is ready, and not while it installs.
tries=0
until curl -fsS --noproxy '*' -o /dev/null "http://127.0.0.1:$PORT/web/login?db=lab" 2>/dev/null; do
  tries=$((tries + 1))
  [ "$tries" -lt 150 ] || { docker logs "$NAME-web" 2>&1 | tail -20 >&2; exit 1; }
  sleep 2
done
docker exec -i "$NAME-web" odoo shell -d lab --db_host "$NAME-db" --db_user odoo --db_password odoo --no-http < "$HERE/seed.py" > "$WORK/seed.log" 2>&1
KEY=$(sed -n 's/^KEY //p' "$WORK/seed.log")
[ -n "$KEY" ] || { tail -20 "$WORK/seed.log" >&2; exit 1; }
cat > "$WORK/server" <<SH
#!/bin/sh
exec env NO_PROXY=127.0.0.1 ODOO_URL=http://127.0.0.1:$PORT ODOO_DB=lab ODOO_API_KEY=$KEY ODOO_YOLO=read ODOO_RPC_TRANSPORT=json2 uvx $SERVER
SH
chmod 700 "$WORK/server"
echo "$SERVER over $(docker exec "$NAME-web" odoo --version)"
python3 "$HERE/probe.py" "$WORK/server" "$REPO/lib/engine/gtmworks-plugin"
