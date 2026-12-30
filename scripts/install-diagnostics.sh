#!/bin/sh
# A failed install check prints a summary of the web and gateway logs before the install is torn down
# (.github/workflows/ci.yml). Logs pass only through scripts/log-summary.mjs, which prints counted fixed fields and never
# log text, and prints nothing when it cannot run. The caller keeps its own exit status whatever this returns. Its node
# helper is pinned by its index digest, as the installer's is (#3186). The logs are those of the install in the folder this
# starts in, which may be a folder of its own; the script that sums them up is this file's checkout's (#4766).
checkout=$(cd "$(dirname "$0")/.." && pwd)
node_image=node:22.14.0-alpine3.21@sha256:9bef0ef1e268f60627da9ba7d7605e8831d5b56ad07487d24d1aa386336d1944
for service in web gateway; do
  echo "--- $service log summary ---" >&2
  docker compose --env-file .env.install -f docker-compose.install.yml logs --no-color --no-log-prefix --tail 300 "$service" 2>/dev/null |
    docker run --rm -i -v "$checkout:/install:ro" "$node_image" \
      node /install/scripts/log-summary.mjs "$service" /install/app /install/package.json >&2 ||
    echo "$service summary unavailable" >&2
done
# How each Engine stands and, when Hermes ended it itself, where it was stuck (#5636). Hermes ends a gateway whose event loop
# has answered nothing for about 90 seconds and writes its threads' stacks in the Engine's own volume, which goes with the
# machine: run 52822568345 failed on a connection its Engine closed, and nothing was left to say why. Of what Hermes wrote only
# fixed shapes are printed, its last stacks whole, the stuck loop's own first: an event's name, count and time, a thread's heading, and a frame's file, line and function.
for engine in $(docker ps -a --filter 'name=^gtmworks-engine-' --format '{{.Names}}' 2>/dev/null); do
  echo "--- $engine ---" >&2
  docker inspect -f 'engine {{.State.Status}} exit {{.State.ExitCode}} out-of-memory {{.State.OOMKilled}} restarts {{.RestartCount}} started {{.State.StartedAt}}' "$engine" >&2 2>/dev/null ||
    echo "$engine state unavailable" >&2
  docker exec "$engine" sh -c 'cd /opt/data/logs && for kept in gateway-exit-diag.log gateway_faulthandler.log; do [ ! -f "$kept" ] || tail -n 200 "$kept"; done
    [ ! -f gateway-shutdown-watchdog.log ] || awk "/^[{]\"event\"/ { n = 0 } n < 3000 { kept[n++] = \$0 } END { for (i = 0; i < n; i++) print kept[i] }" gateway-shutdown-watchdog.log' 2>/dev/null |
    sed -n -E \
      -e 's/^\{"ts": "([0-9T:.+-]+)", "tag": "([a-z_.]+)".*$/engine record \2 \1/p' \
      -e 's/^\{"event": "([a-z_]+)".*"fired_at": "([0-9T:.+-]+)".*$/engine record \1 \2/p' \
      -e 's/^--- ([a-z ()]+) ---$/engine stacks: \1/p' \
      -e 's/^(Fatal Python error: [A-Za-z ]+).*$/engine \1/p' \
      -e 's/^((Current thread|Thread) 0x[0-9a-f]+)( .*)?$/  \1/p' \
      -e 's/^  File "\/opt\/hermes\/([A-Za-z0-9_.\/+-]+)", line ([0-9]+),? in ([A-Za-z0-9_<>.]+)$/    \1:\2 \3/p' >&2 || true
done
