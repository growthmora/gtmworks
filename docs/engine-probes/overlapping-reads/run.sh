#!/bin/sh
# The timing check of #3078: a Conversation page's open beside two first-page reads, before and after the read stopped
# waiting on the Engine's profile list, on a throwaway Engine of the pinned image with Runs going on beside it, then
# removes it. Prints docs/engine-probes/overlapping-reads.md's table again; never run in shared CI.
#
#   sh docs/engine-probes/overlapping-reads/run.sh
#   PROBE_OPENS=40 PROBE_PROFILES=80 PROBE_BUSY=6 sh docs/engine-probes/overlapping-reads/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
# With gtmworks's plugin, whose route a Conversation's messages are read on since #3534.
export STACK_MOUNTS="$REPO/scripts/engine-managed.yml:/etc/hermes/config.yaml:ro
$REPO/scripts/engine-managed.env:/etc/hermes/.env:ro
$REPO/lib/engine/gtmworks-plugin:/opt/hermes/plugins/gtmworks:ro"
exec sh "$HERE/../engine-stack/stack.sh" run overlapping-reads node "$HERE/probe.mjs"
