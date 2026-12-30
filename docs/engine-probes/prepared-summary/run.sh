#!/bin/sh
# The probe of a summary written before it is needed (docs/engine-probes/prepared-summary.md): the same Conversations on two
# throwaway Engines of the pinned image, side by side, each with this release's managed configuration and gtmworks's plugin
# mounted as an install mounts them. One writes its summaries ahead (`compression.prepare_ahead`, as the file says), the other
# only when they are needed. Two changes to the file: no Work sandbox is started, so commands run on the Engine's own disk
# (`terminal.backend: local`), and the second Engine's `prepare_ahead` is off. The fake model takes 3 seconds over a summary.
# It exits non-zero when an answer is not as recorded, and removes everything it made. About two minutes, most of it the Engines starting.
#
#   sh docs/engine-probes/prepared-summary/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$WORK/ahead.yml"
sed -e 's/^  prepare_ahead: true$/  prepare_ahead: false/' "$WORK/ahead.yml" > "$WORK/inline.yml"
grep -q '^  backend: local$' "$WORK/ahead.yml" && grep -q '^  prepare_ahead: true$' "$WORK/ahead.yml" && grep -q '^  prepare_ahead: false$' "$WORK/inline.yml" \
  || { echo "scripts/engine-managed.yml changed shape: the probe could not make its two configurations" >&2; exit 1; }
chmod 755 "$WORK"; chmod 644 "$WORK"/*.yml
export AUX_DELAY_MS=3000
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
run_engine() {
  STACK_MOUNTS="$WORK/$1.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro" \
    sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run "summary-$1" node "$HERE/probe.mjs" "$1" "$WORK/$1.json" > "$WORK/$1.log" 2>&1
}
run_engine ahead & ahead=$!
run_engine inline & inline=$!
bad=0
wait "$ahead" || bad=1
wait "$inline" || bad=1
cat "$WORK/ahead.log" "$WORK/inline.log"
[ "$bad" = 0 ] || exit 1
node "$HERE/compare.mjs" "$WORK/ahead.json" "$WORK/inline.json"
