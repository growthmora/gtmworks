#!/bin/sh
# The probe of #4204: prints docs/engine-probes/routine-look.md's answers again on a throwaway Engine of the pinned image
# with this release's managed configuration and gtmworks's plugin, then removes it. About twelve minutes: it waits for the
# Engine's own scheduler, which ticks once a minute.
#
#   sh docs/engine-probes/routine-look/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/routine-look-files
rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"
cp -R "$REPO/lib/engine/gtmworks-plugin" "$PROBE_DIR/plugin"
cp "$HERE/odoo.py" "$PROBE_DIR/odoo.py"
chmod -R a+rX "$PROBE_DIR"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$PROBE_DIR/plugin:/opt/hermes/plugins/gtmworks:ro
$PROBE_DIR/odoo.py:/opt/probe/odoo.py:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run routine-look node "$HERE/probe.mjs"
