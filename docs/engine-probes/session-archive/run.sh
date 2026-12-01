#!/bin/sh
# The check of #1098 (spec #1089): how fast the pinned Engine marks and unmarks a Conversation's session archived, one
# and twenty in one act, through gtmworks's own Engine driver, on a throwaway Engine of the pinned image, then removes
# it. About three minutes.
#
#   sh docs/engine-probes/session-archive/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/../engine-stack/stack.sh" run session-archive node "$HERE/probe.mjs"
