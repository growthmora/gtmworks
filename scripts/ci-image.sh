#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# CI builds the image in its own job and the browser suite loads it (CI_IMAGE_PREBUILT=true, #403); a local run builds
# it here.
[[ "${CI_IMAGE_PREBUILT:-}" == "true" ]] || bash scripts/docker-build.sh -t gtmworks:ci .
status=$(npx supabase status -o env)
api_url=$(printf '%s\n' "$status" | sed -n 's/^API_URL="\(.*\)"$/\1/p')
service_key=$(printf '%s\n' "$status" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')
jwt_secret=$(printf '%s\n' "$status" | sed -n 's/^JWT_SECRET="\(.*\)"$/\1/p')
jwt_secret=${jwt_secret:-super-secret-jwt-token-with-at-least-32-characters-long}
# Sign a local anonymous token distinct from the rejected development fallback.
anon_key=$(JWT_SECRET="$jwt_secret" node -e 'const c=require("crypto"); const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url"); const p=b({alg:"HS256",typ:"JWT"})+"."+b({role:"anon",iss:"supabase-demo",exp:4102444800}); process.stdout.write(p+"."+c.createHmac("sha256",process.env.JWT_SECRET).update(p).digest("base64url"))')
export NEXT_PUBLIC_SUPABASE_URL="$api_url" NEXT_PUBLIC_SUPABASE_ANON_KEY="$anon_key"
# The JWT secret only signs the anonymous key above; the app is never given it (#446).
export SUPABASE_SERVICE_ROLE_KEY="$service_key"
export WEBHOOK_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= APP_ORIGIN=https://example.test
args=(--network host -e NEXT_PUBLIC_SUPABASE_URL -e NEXT_PUBLIC_SUPABASE_ANON_KEY -e SUPABASE_SERVICE_ROLE_KEY -e WEBHOOK_ENCRYPTION_KEY -e APP_ORIGIN)
trap 'docker rm -f gtmworks-ci gtmworks-worker-ci >/dev/null 2>&1 || true' EXIT
docker run -d --name gtmworks-ci "${args[@]}" gtmworks:ci >/dev/null
docker run -d --name gtmworks-worker-ci "${args[@]}" gtmworks:ci npm run worker >/dev/null
healthy=false
for attempt in $(seq 1 30); do
  if body=$(curl -fsS http://127.0.0.1:3000/api/health) && printf '%s' "$body" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try {const p=JSON.parse(s);process.exit(p.ok===true && p.db===true && typeof p.version==="string" ? 0 : 1)} catch {process.exit(1)}})'; then
    healthy=true
    break
  fi
  sleep 1
done
# The worker proves a finished poll by the line it logs after the Plan board mentions loop's first error-free pass (#2807), never
# by a fixed wait: /api/health reads the database with the anon key, so it can answer while the worker still retries
# `setup_is_open` for up to a minute before any loop starts, and another loop's first pass says nothing of that loop's
# outcome. The deadline covers that minute and a pass; the proof fails without the line, at once on the loop's error, and
# when the worker exits.
worker_seconds=${CI_IMAGE_WORKER_SECONDS:-90}
worker_deadline=$((SECONDS + worker_seconds))
polled=false
while [[ "$healthy" == true ]] && (( SECONDS < worker_deadline )); do
  worker_log=$(docker logs gtmworks-worker-ci 2>&1)
  if grep -q '^worker: first pass finished (Plan board mentions)$' <<<"$worker_log"; then polled=true; break; fi
  grep -q 'Plan board mentions worker:' <<<"$worker_log" && break
  [[ $(docker inspect -f '{{.State.Running}}' gtmworks-worker-ci) == true ]] || break
  sleep 1
done
if [[ "$healthy" != true ]] || [[ "$polled" != true ]] || [[ $(docker inspect -f '{{.State.Running}}' gtmworks-worker-ci) != true ]] || docker logs gtmworks-worker-ci 2>&1 | grep -q 'Plan board mentions worker:'; then
  [[ "$healthy" == true ]] || echo "the image boot proof failed: the app did not answer its health check" >&2
  [[ "$healthy" != true || "$polled" == true ]] || echo "the image boot proof failed: the worker finished no poll within ${worker_seconds} s" >&2
  docker logs gtmworks-ci
  docker logs gtmworks-worker-ci
  exit 1
fi
