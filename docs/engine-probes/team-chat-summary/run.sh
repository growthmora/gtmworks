#!/bin/sh
# The probe of a summary written in the middle of a Team chat's Turn (docs/engine-probes/team-chat-summary.md, #5505): the same chats on
# two throwaway Engines of the pinned image, side by side, each with this release's managed configuration and gtmworks's plugin mounted
# as an install mounts them. One writes its summaries ahead, the other when they are needed; the changes to the file are those of
# prepared-summary/run.sh. It exits non-zero when an answer is not as recorded, and removes everything it made. About three minutes.
# PLUGIN names another folder of the plugin to mount (an older release's, to see the fault).
#
#   sh docs/engine-probes/team-chat-summary/run.sh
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
export AUX_DELAY_MS=2000
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
run_engine() {
  STACK_MOUNTS="$WORK/$1.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
${PLUGIN:-$REPO/lib/engine/gtmworks-plugin}:/opt/hermes/plugins/gtmworks:ro" \
    sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run "team-summary-${TAG:-}$1" node "$HERE/probe.mjs" "$1" > "$WORK/$1.log" 2>&1
}
run_engine ahead & ahead=$!
run_engine inline & inline=$!
bad=0
wait "$ahead" || bad=1
wait "$inline" || bad=1
cat "$WORK/ahead.log" "$WORK/inline.log"
exit $bad
