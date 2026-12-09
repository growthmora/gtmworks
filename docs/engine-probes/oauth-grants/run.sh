#!/bin/sh
# The probe of #2140: prints docs/engine-probes/oauth-grants.md's answers again on the pinned Supabase Auth, then removes
# everything it made. About a minute. It stands up a throwaway Postgres and gotrue:v2.197.0, the same auth image an
# install runs (docker-compose.install.yml), creates two Members and one client both approve, and asks how one Member's
# grant is listed and ended.
#
#   sh docs/engine-probes/oauth-grants/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
NAME=gtmworks-probe-oauth-$$
PG=$NAME-db
AUTH=$NAME-auth
SECRET=probe-secret-0123456789abcdef0123456789abcdef
cleanup() {
  docker rm -f "$AUTH" "$PG" >/dev/null 2>&1 || true
  docker network rm "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT INT TERM
docker network create "$NAME" >/dev/null
docker run -d --name "$PG" --network "$NAME" -p 127.0.0.1::5432 \
  -e POSTGRES_PASSWORD=probe -e POSTGRES_DB=postgres \
  supabase/postgres:17.6.1.136@sha256:f371b5f3f2ac0a05703f33d6e6134515fb2498cab708fb948a0aeb7481467c00 >/dev/null
# The image's entrypoint starts a temporary server for its init scripts, then restarts it: wait until three checks in a
# row, two seconds apart, reach the same server.
ready=0
for _ in $(seq 1 90); do
  if docker exec "$PG" psql -U supabase_admin -d postgres -c 'select 1' >/dev/null 2>&1; then ready=$((ready+1)); else ready=0; fi
  [ "$ready" -ge 3 ] && break
  sleep 2
done
if [ "$ready" -lt 3 ]; then
  docker logs "$PG" 2>&1 | tail -20
  exit 1
fi
# The image's roles have no password; the install's own script gives the auth role one (scripts/install-db.sql), and
# GoTrue reaches Postgres over TCP with it.
docker exec "$PG" psql -U supabase_admin -d postgres -c "alter role supabase_auth_admin password 'probe'" >/dev/null
GOTRUE_ENV="-e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_DATABASE_URL=postgres://supabase_auth_admin:probe@$PG:5432/postgres -e API_EXTERNAL_URL=http://127.0.0.1:9999/auth/v1 -e GOTRUE_SITE_URL=http://127.0.0.1:3000 -e GOTRUE_JWT_SECRET=$SECRET"
# The image carries the auth schema migrations; migrate once, then serve.
docker run --rm --network "$NAME" $GOTRUE_ENV supabase/gotrue:v2.197.0@sha256:1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b auth migrate >/dev/null
docker run -d --name "$AUTH" --network "$NAME" -p 127.0.0.1::9999 $GOTRUE_ENV \
  -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 \
  -e API_EXTERNAL_URL=http://127.0.0.1:9999/auth/v1 \
  -e GOTRUE_SITE_URL=http://127.0.0.1:3000 -e GOTRUE_JWT_SECRET="$SECRET" \
  -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
  -e GOTRUE_DISABLE_SIGNUP=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
  -e GOTRUE_OAUTH_SERVER_ENABLED=true \
  -e GOTRUE_OAUTH_SERVER_AUTHORIZATION_PATH=/oauth/consent \
  -e GOTRUE_OAUTH_SERVER_ALLOW_DYNAMIC_REGISTRATION=true \
  supabase/gotrue:v2.197.0@sha256:1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b auth serve >/dev/null
PORT=$(docker port "$AUTH" 9999/tcp | head -1 | sed 's/.*://')
for _ in $(seq 1 60); do curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; sleep 1; done
DBPORT=$(docker port "$PG" 5432/tcp | head -1 | sed 's/.*://')
GOTRUE_URL="http://127.0.0.1:$PORT" \
DATABASE_URL="postgres://supabase_auth_admin:probe@127.0.0.1:$DBPORT/postgres" \
JWT_SECRET="$SECRET" node "$HERE/probe.mjs"
