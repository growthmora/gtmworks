#!/bin/sh
# Prints docs/engine-probes/after-stop.md's answers again on a throwaway Engine of the pinned image, once without gtmworks's
# start hook and once with it, then removes everything it made. About two minutes; an answer other than the recorded one
# exits non-zero.
#
#   sh docs/engine-probes/after-stop/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
echo 'Without the hook:'
HOOK=without sh "$HERE/../engine-stack/stack.sh" run after-stop node "$HERE/probe.mjs"
echo 'With the hook:'
HOOK=with STACK_MOUNTS="$REPO/scripts/engine-after-stop.sh:/etc/cont-init.d/016-engine-after-stop:ro" \
  sh "$HERE/../engine-stack/stack.sh" run after-stop node "$HERE/probe.mjs"
