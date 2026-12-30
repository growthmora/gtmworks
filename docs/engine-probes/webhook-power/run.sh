#!/bin/sh
# The probe of #5330: what one webhook's own `toolsets` give its Runs, and what a batch of events does, on a throwaway Engine
# of the pinned image with this release's managed configuration and gtmworks's plugin, with one change: no Work sandbox is
# started, so a Run's command runs on the Engine's own disk (`terminal.backend: local`). It prints the answers of
# docs/engine-probes/webhook-power.md, exits non-zero when one is not as recorded, and removes everything it made. About
# four minutes: the Engine is restarted twice.
#
#   sh docs/engine-probes/webhook-power/run.sh
#   KEEP=1 sh docs/engine-probes/webhook-power/run.sh   leave the stack up afterwards (stack.sh down webhook-power)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
FILES=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/webhook-power-files
rm -rf "$FILES"; mkdir -p "$FILES"
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$FILES/managed.yml"
grep -q '^  backend: local$' "$FILES/managed.yml" || { echo "scripts/engine-managed.yml changed shape: the probe could not run its command locally" >&2; exit 1; }
cp "$HERE/../routine-look/odoo.py" "$FILES/odoo.py"
chmod -R a+rX "$FILES"
export STACK_MOUNTS="$FILES/managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro
$FILES/odoo.py:/opt/probe/odoo.py:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run webhook-power node "$HERE/probe.mjs"
