#!/bin/sh
# Prints docs/engine-probes/replaced-engine.md's answers again on three throwaway Engines of the pinned image, side by side,
# then removes everything it made. About two and a half minutes; an answer other than the recorded one exits non-zero.
#
#   sh docs/engine-probes/replaced-engine/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro"
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
# The claim's time and the grace a new worker gets are made short, so the wait past them is.
export STACK_ENV='HERMES_KANBAN_CLAIM_TTL_SECONDS=10
HERMES_KANBAN_CRASH_GRACE_SECONDS=3' STACK_MOUNTS="$MANAGED"
one() { CASE=$1 sh "$HERE/../engine-stack/stack.sh" run "replaced-$1" node "$HERE/probe.mjs" > "$OUT/$1" 2>&1; }
one unnamed & unnamed=$!
one named & named=$!
one renamed & renamed=$!
failed=0
wait "$unnamed" || failed=1
wait "$named" || failed=1
wait "$renamed" || failed=1
for name in unnamed named renamed; do echo "$name:"; cat "$OUT/$name"; done
exit "$failed"
