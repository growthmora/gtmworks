#!/bin/sh
# Probe of the team chat grill of 2026-11-30: prints docs/engine-probes/team-chat-viewer.md's answers again on a throwaway
# Engine of the pinned image, then removes it. The Engine runs with the install's managed configuration mounted where
# scripts/engine-template.yml mounts it; no Work sandbox is needed, because the probe's turns call no terminal. The probe
# itself uses only the Engine's routes, and viewer.py runs inside the Engine's container for the viewer's side of a chat
# (its local gateway socket). gtmworks's plugin is mounted where the template mounts it, because question 5 is its
# `team-chat-watch` route (#2081, ADR 0041): the one way in gtmworks's server has to the chat's frames. It runs at every bump of
# the Engine pin (docs/agents/checks.md, "Every Engine pin bump: the Team chat probe"), and a changed answer fails the bump.
# About five minutes: the Engine's own start, four turns, and one restart.
#
#   sh docs/engine-probes/team-chat-viewer/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
# The plugin as an install mounts it: its package, written from the checkout's source with its revision in plugin.yaml
# (lib/engine/plugin-package.mjs, #3206), into a new folder of this run's own that no other run writes.
# An absolute path, as Docker takes a volume's source, whatever TMPDIR names.
PLUGIN_PACKAGE=$(cd "$(mktemp -d "${TMPDIR:-/tmp}/gtmworks-team-chat-viewer-plugin.XXXXXX")" && pwd)
node "$REPO/lib/engine/plugin-package-write.mjs" write "$REPO/lib/engine/gtmworks-plugin" "$PLUGIN_PACKAGE" > /dev/null
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/scripts/engine-ssh-sync-files.sh:/etc/cont-init.d/06-engine-ssh-sync-files:ro
$PLUGIN_PACKAGE:/opt/hermes/plugins/gtmworks:ro"
# As scripts/engine-template.yml: a failing cont-init hook stops the Engine, and the workers' scratch is the root's.
export STACK_ENV="S6_BEHAVIOUR_IF_STAGE2_FAILS=2
TMPDIR=/opt/data/cache/scratch"
exec sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run team-chat-viewer node "$HERE/probe.mjs"
