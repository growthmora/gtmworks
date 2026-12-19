#!/bin/sh
# The memory and learning probe of #3707 (slice 2): prints the answers of docs/engine-probes/memory-learning.md (M1-M6)
# again on a throwaway Engine of the pinned image, then removes everything it made. About three minutes.
#
#   sh docs/engine-probes/memory-learning/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/memory-learning/run.sh   leave the stack up (stack.sh down memory-learning)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml) and gtmworks's plugin, mounted
# where scripts/engine-template.yml mounts them. It makes one profile, writes three of its settings, starts one Run on the
# stack's fake model that saves one note, pauses and resumes its curator, and asks it to run once; no key.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=memory-learning
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/memory-learning-files
rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"
cp -R "$REPO/lib/engine/gtmworks-plugin" "$PROBE_DIR/plugin"
chmod -R a+rX "$PROBE_DIR/plugin"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$PROBE_DIR/plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
if [ "${PROBE_KEEP:-0}" = 1 ]; then trap 'echo "the plugin it mounted is in $PROBE_DIR"' EXIT INT TERM
else trap 'sh "$REPO/docs/engine-probes/engine-stack/stack.sh" down "$NAME"; rm -rf "$PROBE_DIR"' EXIT INT TERM; fi
KEEP=1 sh "$REPO/docs/engine-probes/engine-stack/stack.sh" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/probe.mjs"
