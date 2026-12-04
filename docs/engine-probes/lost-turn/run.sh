#!/bin/sh
# Probe of #1407: prints docs/engine-probes/lost-turn.md's answers again on a throwaway Engine of the pinned image,
# then removes every container, volume and network it made. About two minutes.
#
#   sh docs/engine-probes/lost-turn/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/../engine-stack/stack.sh" run lost-turn node "$HERE/probe.mjs"
