#!/bin/sh
# The side jobs probe of #1262 (spec #1126, vault decisions 0099 and 0101): prints the answers of
# docs/engine-probes/settings-schema.md (section 5, J1-J4) again on a throwaway Engine of the pinned image, then removes
# everything it made. About two minutes.
#
#   sh docs/engine-probes/settings-schema/side-jobs-run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/settings-schema/side-jobs-run.sh   leave the stack up (stack.sh down side-jobs)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml), which enables gtmworks's plugin
# and nothing else, with this checkout's plugin mounted where scripts/engine-template.yml mounts it. It makes three
# profiles, writes their side jobs' settings, starts Runs on the stack's fake model and makes one Agent with the plugin's
# own tool; no key. On a rootless Docker run it as STACK_PUBLISH=1 STACK_INTERNAL=0, and give free ports if another probe
# runs: STACK_RUN_PORT=28645 STACK_MANAGE_PORT=29122 STACK_MODEL_PORT=28083.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=side-jobs
# The unlockable Engine's user must read the plugin, as scripts/engine-template.yml mounts a world-readable one.
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/side-jobs-files
rm -rf "$PROBE_DIR"; mkdir -p "$PROBE_DIR"
cp -R "$REPO/lib/engine/gtmworks-plugin" "$PROBE_DIR/plugin"
chmod -R a+rX "$PROBE_DIR/plugin"
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$PROBE_DIR/plugin:/opt/hermes/plugins/gtmworks:ro"
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
if [ "${PROBE_KEEP:-0}" = 1 ]; then trap 'echo "the plugin it mounted is in $PROBE_DIR"' EXIT INT TERM
else trap 'sh "$REPO/docs/engine-probes/engine-stack/stack.sh" down "$NAME"; rm -rf "$PROBE_DIR"' EXIT INT TERM; fi
# The stack is left up by stack.sh itself; the trap above takes it down unless PROBE_KEEP=1, also when its start fails.
KEEP=1 sh "$REPO/docs/engine-probes/engine-stack/stack.sh" up "$NAME"
STATE=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}
grep -q '^  enabled: \[gtmworks\]$' "$REPO/scripts/engine-managed.yml" || { echo 'scripts/engine-managed.yml no longer enables only gtmworks: the probe cannot say so' >&2; exit 1; }
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/side-jobs-probe.mjs"
