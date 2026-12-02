#!/bin/sh
# The probe of #1258 (spec #1126, vault decisions 0099 and 0101): prints the answers of the "A Routine's text, model and
# Skills" part of docs/engine-probes/routines.md again on a throwaway Engine of the pinned image, then removes everything
# it made. The Engine runs with this release's managed configuration and gtmworks's plugin, mounted where
# scripts/engine-template.yml mounts them, pointed at the probes' fake model. About two minutes.
#
#   sh docs/engine-probes/routine-fields/run.sh
#   KEEP=1 sh docs/engine-probes/routine-fields/run.sh   leave the stack up afterwards (stack.sh down routine-fields)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/routine-fields-files
rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"
cp -R "$REPO/lib/engine/gtmworks-plugin" "$PROBE_DIR/plugin"
chmod -R a+rX "$PROBE_DIR/plugin"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$PROBE_DIR/plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run routine-fields node "$HERE/probe.mjs"
