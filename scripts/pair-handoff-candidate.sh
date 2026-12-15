#!/usr/bin/env bash
# The candidate app image B of the isolated pair handoff proof (#3502): the checkout's own committed source with one
# presentation-only change, a stylesheet rule in the shell's and Settings' stylesheets that no element uses, built as
# the app image is (scripts/docker-build.sh). Nothing else differs: the same Engine, worker, migrations, schema, routes,
# authorization and Plan board contract, so its served pair is a published presentation-only delta from A's build of the
# same commit; it is never published or pushed anywhere.
# With PAIR_CANDIDATE_KIND=repeat it is instead A's own source built again, unchanged (#3525): two builds of one source,
# whose identities must differ all the same. Either way the build stage runs afresh, never from the build cache, so the
# image is a build of its own (scripts/build.sh gives each its identity).
#   [PAIR_CANDIDATE_KIND=changed|repeat] bash scripts/pair-handoff-candidate.sh <checkout> <image tag> <scratch folder> [docker build options]
set -euo pipefail
src=$1 tag=$2 scratch=$3
shift 3
copy=$(mktemp -d "$scratch/pair-candidate.XXXXXX")
trap 'rm -rf "$copy"' EXIT
git -C "$src" archive HEAD | tar -x -C "$copy"
if [[ ${PAIR_CANDIDATE_KIND:-changed} == changed ]]; then
  rule=$'\n/* #3502 pair handoff proof: candidate B, a presentation-only change. */\n.pair-proof-b{outline-offset:1px}\n'
  printf '%s' "$rule" >> "$copy/app/shell.css"
  printf '%s' "$rule" >> "$copy/app/settings.css"
fi
bash "$src/scripts/docker-build.sh" "$@" --no-cache-filter build -q -t "$tag" "$copy" > /dev/null
