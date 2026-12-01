#!/bin/sh
# The image-backend probe of #1131 (spec #1126, vault decision 0099): prints the answers of
# docs/engine-probes/image-provider.md again on a throwaway Engine of the pinned image, then removes everything it made.
# About two minutes.
#
#   sh docs/engine-probes/image-provider/run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/image-provider/run.sh   leave the stack up (stack.sh down image-provider)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml), which enables gtmworks's plugin
# and nothing else, with the plugin mounted where scripts/engine-template.yml mounts it. The probe writes a test
# credential into the root profile's auth.json (never a real one), as a ChatGPT sign-in would be there. On a rootless
# Docker run it as STACK_PUBLISH=1 STACK_INTERNAL=0, and give free ports if another probe runs:
# STACK_RUN_PORT=28643 STACK_MANAGE_PORT=29120 STACK_MODEL_PORT=28081.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=image-provider
# The unlockable Engine's user must read the plugin, as scripts/engine-template.yml mounts a world-readable one.
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/image-provider-files
rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"
cp -R "$REPO/lib/engine/gtmworks-plugin" "$PROBE_DIR/plugin"
chmod -R a+rX "$PROBE_DIR/plugin"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$PROBE_DIR/plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
KEEP=1 sh "$REPO/docs/engine-probes/engine-stack/stack.sh" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
grep -q '^  enabled: \[gtmworks\]$' "$REPO/scripts/engine-managed.yml" || { echo 'scripts/engine-managed.yml no longer enables only gtmworks: the probe cannot say so' >&2; exit 1; }
if [ "${PROBE_KEEP:-0}" = 1 ]; then trap 'echo "the plugin it mounted is in $PROBE_DIR"' EXIT INT TERM
else trap 'sh "$REPO/docs/engine-probes/engine-stack/stack.sh" down "$NAME"; rm -rf "$PROBE_DIR"' EXIT INT TERM; fi
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/probe.mjs"
