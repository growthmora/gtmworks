#!/bin/sh
# A failed install check prints a summary of the web and gateway logs, and how each Engine stands (below), before the install is torn
# down (.github/workflows/ci.yml). The web and gateway logs pass only through scripts/log-summary.mjs, which prints counted fixed fields and never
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
# the shapes below are printed: a record's name and time, a stack's heading, a thread's number, and a frame's file, line and
# function, never a value. Of the stacks and of a crash, the last ones, from their start: the stuck loop's own come first.
# last <start>: from the last line that matches it, so a long dump keeps the line that names it (#5666).
last() { awk -v start="$1" '$0 ~ start { n = 0 } n < 3000 { line[n++] = $0 } END { for (i = 0; i < n; i++) print line[i] }'; }
kept() { docker cp "$1:/opt/data/logs/$2" - 2>/dev/null | tar -xO 2>/dev/null; }
for engine in $(docker ps -a --filter 'name=^gtmworks-engine-' --format '{{.Names}}' 2>/dev/null); do
  echo "--- $engine ---" >&2
  docker inspect -f 'engine {{.State.Status}} exit {{.State.ExitCode}} out-of-memory {{.State.OOMKilled}} restarts {{.RestartCount}} started {{.State.StartedAt}}' "$engine" >&2 2>/dev/null ||
    echo "$engine state unavailable" >&2
  # Copied, not read inside: an Engine that stopped still has its records.
  { kept "$engine" gateway-exit-diag.log | tail -n 200
    kept "$engine" gateway_faulthandler.log | last '^Fatal Python error'
    kept "$engine" gateway-shutdown-watchdog.log | last '^[{]"event"'; } |
    sed -n -E \
      -e 's/^\{"ts": "([0-9T:.+-]+)", "tag": "([A-Za-z_.]+)".*$/engine record \2 \1/p' \
      -e 's/^\{"event": "([a-z_]+)".*"fired_at": "([0-9T:.+-]+)".*$/engine record \1 \2/p' \
      -e 's/^--- (monitored gateway loop thread stack|faulthandler dump \(all threads\)) ---$/engine stacks: \1/p' \
      -e 's/^Fatal Python error: (Segmentation fault|Aborted|Bus error|Illegal instruction|Floating point exception).*$/engine crashed: \1/p' \
      -e 's/^((Current thread|Thread) 0x[0-9a-f]+)( .*)?$/  \1/p' \
      -e 's/^  File "(\/opt\/hermes\/|<)([A-Za-z0-9_.\/+ -]+)>?", line ([0-9]+),? in ([A-Za-z0-9_<>.]+)$/    \2:\3 \4/p' |
    grep . >&2 || echo "$engine kept no record" >&2
done
