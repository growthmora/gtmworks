#!/bin/sh
# The tools and safety probe of #3707 (slice 4): prints the answers of docs/engine-probes/tools-safety.md (T1-T4)
# again on a throwaway Engine of the pinned image, then removes everything it made. About two minutes.
#
#   sh docs/engine-probes/tools-safety/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/tools-safety/run.sh   leave the stack up (stack.sh down tools-safety)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml) and gtmworks's plugin, mounted
# where scripts/engine-template.yml mounts them. It makes one profile, writes its approval and safety settings, picks its
# web search backend through the Engine's own picker and reads its egress status; no key, no Run.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=tools-safety
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/tools-safety-files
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
