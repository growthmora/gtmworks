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
