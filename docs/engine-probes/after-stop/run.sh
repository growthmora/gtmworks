#!/bin/sh
# Prints docs/engine-probes/after-stop.md's answers again on a throwaway Engine of the pinned image, once without gtmworks's
# start hook and once with it, then removes everything it made. About two minutes; an answer other than the recorded one
# exits non-zero.
#
#   sh docs/engine-probes/after-stop/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
# As an install starts its Engines: without the managed settings Hermes also fetches plugins of its own as a profile is made.
MANAGED="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro"
echo 'Without the hook:'
HOOK=without STACK_MOUNTS="$MANAGED" sh "$HERE/../engine-stack/stack.sh" run after-stop node "$HERE/probe.mjs"
echo 'With the hook:'
HOOK=with STACK_MOUNTS="$MANAGED
$REPO/scripts/engine-after-stop.sh:/etc/cont-init.d/016-engine-after-stop:ro" \
  sh "$HERE/../engine-stack/stack.sh" run after-stop node "$HERE/probe.mjs"
