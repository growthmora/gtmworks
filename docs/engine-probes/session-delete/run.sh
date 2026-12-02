#!/bin/sh
# The record of #1261: the pinned Engine's routes to delete and to export a session, what each answers, what an export
# holds, what a delete does to a Run still open in the session, and whether a deleted session comes back. It stands up
# the throwaway Engine of engine-stack/, runs probe.mjs beside this file, and removes everything it made. About three
# minutes.
#
#   sh docs/engine-probes/session-delete/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/../engine-stack/stack.sh" run session-delete node "$HERE/probe.mjs"
