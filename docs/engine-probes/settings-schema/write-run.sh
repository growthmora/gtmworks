#!/bin/sh
# The settings write probe of #1212 (spec #1126, vault decision 0099): prints the answers of
# docs/engine-probes/settings-schema.md (W1-W5) again on a throwaway Engine of the pinned image, then removes everything it made.
# About three minutes.
#
#   sh docs/engine-probes/settings-schema/write-run.sh
#   PROBE_KEEP=1 sh docs/engine-probes/settings-schema/write-run.sh   leave the stack up (stack.sh down settings-write)
#
# The Engine runs with the install's managed configuration (scripts/engine-managed.yml), which enables gtmworks's plugin
# and nothing else, with the plugin mounted where scripts/engine-template.yml mounts it. It makes one profile, writes its
# settings and starts two Runs on the stack's fake model; no key. On a rootless Docker run it as
# STACK_PUBLISH=1 STACK_INTERNAL=0, and give free ports if another probe runs:
# STACK_RUN_PORT=28644 STACK_MANAGE_PORT=29121 STACK_MODEL_PORT=28082.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
NAME=settings-write
# The unlockable Engine's user must read the plugin, as scripts/engine-template.yml mounts a world-readable one.
PROBE_DIR=${STACK_STATE:-${TMPDIR:-/tmp}/gtmworks-engine-stack}/settings-write-files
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
grep -q '^  auto_start: true$' "$REPO/scripts/engine-managed.yml" || { echo 'scripts/engine-managed.yml no longer holds bot_desktop.auto_start: W3 has no held key to write' >&2; exit 1; }
set -a; . "$STATE/$NAME.env"; set +a
cd "$REPO"
node "$HERE/write-probe.mjs"
