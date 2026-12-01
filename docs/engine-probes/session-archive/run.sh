#!/bin/sh
# The check of #1098 (spec #1089): how fast the pinned Engine marks and unmarks a Conversation's session archived, one
# and twenty in one act, through gtmworks's own Engine driver, on a throwaway Engine of the pinned image, then removes
# it. About three minutes.
#
#   sh docs/engine-probes/session-archive/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
# A round count that times nothing is refused here, before stack.sh stands an Engine up (#1144); probe.mjs refuses it too.
rounds=${PROBE_ROUNDS-20}
case $rounds in ''|*[!0-9]*) bad=1 ;; *[1-9]*) bad= ;; *) bad=1 ;; esac
if [ -n "$bad" ]; then echo "PROBE_ROUNDS is a whole number of rounds above 0, not $rounds" >&2; exit 2; fi
exec sh "$HERE/../engine-stack/stack.sh" run session-archive node "$HERE/probe.mjs"
