#!/bin/sh
# Probe of #1260: prints docs/engine-probes/library-writes.md's answers again on a throwaway Engine of the pinned image,
# then removes it. The Company's work folder is a volume of its own mounted read-only at /opt/data/work, as
# scripts/engine-template.yml mounts it (#395); no Work sandbox is started, so the ssh workspace answers as an Engine whose
# sandbox is not there. About a minute.
#
#   sh docs/engine-probes/library-writes/run.sh
#   KEEP=1 sh docs/engine-probes/library-writes/run.sh   leave the stack up afterwards (stack.sh down library-writes)
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
WORK=probe-library-writes-work
docker volume rm "$WORK" >/dev/null 2>&1 || true
docker volume create "$WORK" >/dev/null
# What the sandbox would have written: one Agent's folder with a file and a folder, owned by the sandbox's user, not the Engine's.
docker run --rm -v "$WORK:/work" node:22.14.0-alpine3.21 sh -ec '
mkdir -p /work/ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/brief && echo "the brief" > /work/ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/brief/notes.txt
echo seed > /work/ag-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/seed.txt && chown -R 1000:1000 /work'
if [ "${KEEP:-0}" != 1 ]; then trap 'docker volume rm "$WORK" >/dev/null 2>&1 || true' EXIT; fi
export STACK_MOUNTS="$WORK:/opt/data/work:ro"
export STACK_ENV="TMPDIR=/opt/data/cache/scratch"
cd "$REPO"
sh "$REPO/docs/engine-probes/engine-stack/stack.sh" run library-writes node "$HERE/probe.mjs"
