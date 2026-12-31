#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# The production shape: the production image behind a Caddy reverse proxy on a real-looking host name over HTTPS,
# as on a public install behind HTTPS. Playwright starts this script and waits for the line "PROXY STACK READY".
# It needs the local Supabase stack (scripts/local-db.sh) and the image gtmworks:ci (scripts/ci-image.sh builds it).
host=app.gtmworks.test
# The ports come from playwright.proxy.config.ts (tests/lane.mjs names them): Caddy serves on a port of the test stacks'
# own range on loopback, never on 443, which another listener on the machine can hold (#2921). The public origin keeps no
# port: the browser reaches $host:443 through scripts/proxy-tunnel.mjs, and the checks below through curl's --connect-to.
port=${PROXY_PORT:?PROXY_PORT is the port playwright.proxy.config.ts gives}
tunnel_port=${PROXY_TUNNEL_PORT:?PROXY_TUNNEL_PORT is the port playwright.proxy.config.ts gives}
# The tunnel's address, which scripts/proxy-tunnel.mjs reads too: a test names one of its own (#5634).
export PROXY_TUNNEL_HOST=${PROXY_TUNNEL_HOST:-127.0.0.1}
work=$(mktemp -d)
stop_containers() { docker rm -f gtmworks-proxy-app gtmworks-proxy-caddy >/dev/null 2>&1 || true; docker volume rm gtmworks-proxy-caddy-data >/dev/null 2>&1 || true; }
tunnel=
trap 'stop_containers; [[ -z $tunnel ]] || kill "$tunnel" 2>/dev/null || true; rm -rf "$work"' EXIT INT TERM
# A stack that does not start names what holds a port in the test stacks' range, the proxy's included (#1621).
not_started() { docker logs gtmworks-proxy-app 2>&1 || true; docker logs gtmworks-proxy-caddy 2>&1 || true; node scripts/ci-runner.mjs holders || true; exit 1; }
stop_containers
[[ -n "$(docker image ls -q gtmworks:ci)" ]] || bash scripts/docker-build.sh -t gtmworks:ci .
status=$(npx supabase status -o env)
api_url=$(printf '%s\n' "$status" | sed -n 's/^API_URL="\(.*\)"$/\1/p')
service_key=$(printf '%s\n' "$status" | sed -n 's/^SERVICE_ROLE_KEY="\(.*\)"$/\1/p')
jwt_secret=$(printf '%s\n' "$status" | sed -n 's/^JWT_SECRET="\(.*\)"$/\1/p')
jwt_secret=${jwt_secret:-super-secret-jwt-token-with-at-least-32-characters-long}
anon_key=$(JWT_SECRET="$jwt_secret" node -e 'const c=require("crypto"); const b=x=>Buffer.from(JSON.stringify(x)).toString("base64url"); const p=b({alg:"HS256",typ:"JWT"})+"."+b({role:"anon",iss:"supabase-demo",exp:4102444800}); process.stdout.write(p+"."+c.createHmac("sha256",process.env.JWT_SECRET).update(p).digest("base64url"))')
export NEXT_PUBLIC_SUPABASE_URL="$api_url" NEXT_PUBLIC_SUPABASE_ANON_KEY="$anon_key"
# The JWT secret only signs the anonymous key above; the app is never given it (#446).
export SUPABASE_SERVICE_ROLE_KEY="$service_key"
export WEBHOOK_ENCRYPTION_KEY=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA= APP_ORIGIN="https://$host"
cat > "$work/Caddyfile" <<CADDY
{
	admin off
	local_certs
	auto_https disable_redirects
	default_sni $host
}
$host:$port {
	bind 127.0.0.1
	reverse_proxy 127.0.0.1:3000
}
CADDY
# Caddy pulled and run with an empty client config, so with no Docker Hub login: the runner's own config holds one Docker
# Hub refuses ("authentication required - incorrect username or password", then "too many failed login attempts"), sent
# with every pull, and it failed the whole shard before a test ran on run 49889974857 (#3565, as #3568 for the install
# machine). Pinned by digest and read through Google's mirror of Docker Hub first, as CI's builders and the install machine
# are (#2817, #3164); Docker Hub by the same digest, so the same bytes, when the mirror cannot answer.
caddy_image='caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7'
caddy="mirror.gcr.io/library/$caddy_image"
# Only the login is left out: the selected context is kept, so Caddy starts on the daemon its certificate is read from and
# it is removed on, never on the default one beside it (CodeRabbit on #3596).
mkdir "$work/no-account"
context=$(docker context show 2>/dev/null || echo default)
if [[ $context != default ]]; then
  ln -s "${DOCKER_CONFIG:-$HOME/.docker}/contexts" "$work/no-account/contexts"
  printf '{"currentContext": "%s"}\n' "$context" > "$work/no-account/config.json"
fi
DOCKER_CONFIG="$work/no-account" docker pull -q "$caddy" >/dev/null || caddy=$caddy_image
DOCKER_CONFIG="$work/no-account" docker run -d --name gtmworks-proxy-caddy --network host -v gtmworks-proxy-caddy-data:/data -v "$work/Caddyfile:/etc/caddy/Caddyfile:ro" "$caddy" >/dev/null
for attempt in $(seq 1 60); do
  docker exec gtmworks-proxy-caddy cat /data/caddy/pki/authorities/local/root.crt > "$work/root.crt" 2>/dev/null && [[ -s "$work/root.crt" ]] && break
  sleep 1
done
[[ -s "$work/root.crt" ]] || not_started
chmod 644 "$work/root.crt"
# The server trusts the proxy's certificate authority the way the production server trusts a public one,
# and resolves the public name to this machine.
docker run -d --name gtmworks-proxy-app --network host --add-host "$host:127.0.0.1" -v "$work/root.crt:/ca/root.crt:ro" -e NODE_EXTRA_CA_CERTS=/ca/root.crt \
  -e NEXT_PUBLIC_SUPABASE_URL -e NEXT_PUBLIC_SUPABASE_ANON_KEY -e SUPABASE_SERVICE_ROLE_KEY -e WEBHOOK_ENCRYPTION_KEY -e APP_ORIGIN gtmworks:ci >/dev/null
# Straight to the local proxy, never through the machine's own HTTPS_PROXY: a cloud session's (#562) cannot reach this
# made-up host and answers 502.
for attempt in $(seq 1 60); do
  curl -fsS --noproxy '*' --cacert "$work/root.crt" --connect-to "$host:443:127.0.0.1:$port" "https://$host/api/health" >/dev/null 2>&1 && break
  sleep 1
done
curl -fsS --noproxy '*' --cacert "$work/root.crt" --connect-to "$host:443:127.0.0.1:$port" "https://$host/api/health" || not_started
# Ready only on the tunnel's own ready line, never on whatever answers at its port: another process holding the port
# answered that check while the tunnel had exited on EADDRINUSE, and the browser's traffic went to it (#2939).
node scripts/proxy-tunnel.mjs "$host" "$tunnel_port" "$port" > "$work/tunnel.out" &
tunnel=$!
tunnel_ready() { grep -qxF "proxy tunnel: $host:443 -> 127.0.0.1:$port, on $PROXY_TUNNEL_HOST:$tunnel_port" "$work/tunnel.out"; }
for attempt in $(seq 1 300); do
  tunnel_ready && break
  kill -0 "$tunnel" 2>/dev/null || break
  sleep 0.1
done
cat "$work/tunnel.out"
tunnel_ready && kill -0 "$tunnel" 2>/dev/null || not_started
echo
echo "PROXY STACK READY"
# Keep the server log in the test output: a rejected request leaves its reason here.
docker logs -f gtmworks-proxy-app 2>&1 &
logs=$!
wait "$logs"
