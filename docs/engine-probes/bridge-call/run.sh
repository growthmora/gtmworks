#!/bin/sh
# Probe of #1453: prints docs/engine-probes/bridge-call.md's answers again on a throwaway Engine of the pinned image,
# then removes every container, volume and network it made. About a minute.
#
#   sh docs/engine-probes/bridge-call/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/../engine-stack/stack.sh" run bridge-call node "$HERE/probe.mjs"
