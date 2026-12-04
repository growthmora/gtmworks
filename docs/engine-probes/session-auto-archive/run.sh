#!/bin/sh
# The record of #1470: the pinned Engine's own sweep of stale sessions (sessions.auto_archive and
# sessions.auto_archive_days of a profile), written through gtmworks's own driver, and what it does to an idle session,
# a fresh one and a profile that leaves it off; then the restore. It stands up the throwaway Engine of engine-stack/,
# runs probe.mjs beside this file, and removes everything it made. About four minutes.
#
#   sh docs/engine-probes/session-auto-archive/run.sh
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
exec sh "$HERE/../engine-stack/stack.sh" run session-auto-archive node "$HERE/probe.mjs"
