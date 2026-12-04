#!/bin/sh
# Probe of #1330: prints docs/engine-probes/stopped-turn.md's answers again on a throwaway Engine of the pinned image,
# then removes every container, volume and network it made. About a minute.
#
#   sh docs/engine-probes/stopped-turn/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/../engine-stack/stack.sh" run stopped-turn node "$HERE/probe.mjs"
