#!/usr/bin/env bash
# The browser spec files a pull request's `specs` stage repeats ten times (#2342), NUL-separated on stdout: the one list,
# read by that stage (`ci.sh specs`) and by the `area-specs` plan (the classify step in .github/workflows/ci.yml), which
# leaves out exactly these because the `specs` stage runs them (#3557). A list computed twice, one from the pull request's
# three-dot diff and one from the merge commit, left a spec `main` already had out of both stages.
#
#   bash scripts/pr-specs.sh <base sha> [tests]   exits 2 without a commit, 1 when the diff cannot be read (never an empty
#                                                 list); with `tests`, the node and component tests it adds or changes
#                                                 instead, which scripts/repeat-tests.mjs repeats (#4182)
#
# The checkout is GitHub's pull request merge commit, "Merge <head> into <base>": its first parent is the base branch this
# run tests against. The event's base commit is where the branch was cut, so a branch that merged main would count
# main's own changes too. Added or changed spec files, never a deleted one (a path Playwright cannot find fails the run)
# nor the proxy suite's (`integration` runs those on the proxy stack).
set -euo pipefail
base=${1:-}
paths=('tests/*.spec.ts' 'tests/**/*.spec.ts')
if [[ ${2:-} == tests ]]; then paths=('tests/*.test.mjs' 'tests/**/*.test.mjs' 'tests/components/*.test.tsx' 'tests/components/**/*.test.tsx'); fi
[[ $base =~ ^[a-f0-9]{40}$ ]] || { echo 'the specs list takes the pull request base commit' >&2; exit 2; }
tested=$base
if [[ $(git log -1 --format=%s HEAD) =~ ^Merge\ [0-9a-f]{40}\ into\ [0-9a-f]{40}$ ]]; then tested=$(git rev-parse HEAD^1); fi
changed_file=$(mktemp)
trap 'rm -f "$changed_file"' EXIT
if ! git diff --no-ext-diff --no-renames --name-only -z --diff-filter=d "$tested" HEAD -- "${paths[@]}" > "$changed_file"; then
  echo "the specs list cannot read the diff against $tested" >&2
  exit 1
fi
while IFS= read -r -d '' spec; do [[ $spec == tests/proxy/* ]] || printf '%s\0' "$spec"; done < "$changed_file"
