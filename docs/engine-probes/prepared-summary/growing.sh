#!/bin/sh
# The probe of a summary that grows at each compaction (docs/engine-probes/prepared-summary.md, #5310): one Conversation on each of two
# throwaway Engines of the pinned image, side by side, with this release's managed configuration and gtmworks's plugin. One has the
# file's own limit on the wait for a summary, the other the 900 seconds of before #5310. The fake model writes 49 tokens a second and keeps
# the whole summary before it, as a live Agent's did. Every time is sixty times shorter: the file's here, those fixed in Hermes's code by
# the probe's own plugin (fast-clock/). It exits non-zero when an answer is not as recorded, and removes everything it made. About three minutes.
#
#   sh docs/engine-probes/prepared-summary/growing.sh          the file's limit beside the 900 seconds
#   sh docs/engine-probes/prepared-summary/growing.sh prune    the 900 seconds with old tool results dropped from 100,000 tokens on
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
FASTER=60
# The limit #5310 names, which the file must hold a Turn to, and the one before it.
NAMED=600
BEFORE=900
FILE="$REPO/scripts/engine-managed.yml"
LIMIT=$(sed -n 's/^  context_total_ceiling_seconds: \([0-9]*\)$/\1/p' "$FILE")
if [ -z "$LIMIT" ] || ! grep -q '^  backend: ssh$' "$FILE" || grep -q '^auxiliary:' "$FILE"; then
  echo "scripts/engine-managed.yml changed shape: the probe could not make its configurations" >&2; exit 1
fi
# The two silence limits are Hermes's defaults (120 and 300 seconds), which the file leaves alone.
configure() {
  sed -e 's/^  backend: ssh$/  backend: local/' \
    -e "s/^  context_total_ceiling_seconds: .*/  context_total_ceiling_seconds: $(($2 / FASTER))\n  context_timeout_seconds: $((120 / FASTER))\n  proactive_prune_tokens: $3/" "$FILE" > "$WORK/$1.yml"
  printf 'auxiliary:\n  compression:\n    timeout: %s\n' $((300 / FASTER)) >> "$WORK/$1.yml"
}
chmod 755 "$WORK"
export SUMMARY_PACE=$((49 * FASTER))
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
run_engine() {
  configure "$1" "$2" "$3"; chmod 644 "$WORK/$1.yml"
  STACK_MOUNTS="$WORK/$1.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$HERE/fast-clock:/opt/hermes/plugins/fast-clock:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
    sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run "growing-$1" node "$HERE/growing.mjs" "$1" "$WORK/$1.json" > "$WORK/$1.log" 2>&1 \
    || { cat "$WORK/$1.log"; return 1; }
}
if [ "${1:-}" = prune ]; then
  run_engine prune $BEFORE 100000
  node "$HERE/growing-compare.mjs" $BEFORE "$WORK/prune.json"
  exit
fi
run_engine limit "$LIMIT" 0 & limit=$!
run_engine before $BEFORE 0 & before=$!
bad=0
wait "$limit" || bad=1
wait "$before" || bad=1
[ "$bad" = 0 ] || exit 1
node "$HERE/growing-compare.mjs" $NAMED "$WORK/limit.json" "$WORK/before.json"
