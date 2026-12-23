#!/bin/sh
# Probe of #4492: prints docs/engine-probes/agents-update.md's answers again on a throwaway Engine of the pinned image,
# with this release's managed configuration and plugin, then removes every container, volume and network it made. About
# four minutes, most of it the Engine's own minute ticks.
#
#   sh docs/engine-probes/agents-update/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
MANAGED=$(mktemp)
trap 'rm -f "$MANAGED"' EXIT
sed -e 's/^  backend: ssh$/  backend: local/' "$REPO/scripts/engine-managed.yml" > "$MANAGED"
grep -q '^  backend: local$' "$MANAGED" || { echo "scripts/engine-managed.yml changed shape: the probe could not run its files locally" >&2; exit 1; }
chmod 644 "$MANAGED"
export STACK_MOUNTS="$MANAGED:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$REPO/scripts/engine-listener-address.py:/etc/hermes/listener-address.py:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
# The Engine finds its own address by its default route, as an install's does.
export STACK_INTERNAL=0
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run agents-update node "$HERE/probe.mjs"
