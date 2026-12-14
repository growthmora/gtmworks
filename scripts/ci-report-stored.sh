#!/usr/bin/env bash
# Whether the Playwright report the artifact store holds is this attempt's own (#3211), read by the last step of
# .github/actions/upload-playwright-report when both uploads failed: the first may have committed before its answer was
# lost. REPORT_PATH is the report's folder or glob of folders on this runner; STORED is the folder the stored copy was read
# back into, empty when the store holds none. The copy counts only when it holds exactly the report's files, each at the
# same path and byte for byte. Paths are read as upload-artifact lays them out: relative to the one folder matched, or to
# the folders' common parent when the glob matches several, and hidden files are left out as it leaves them out.
set -euo pipefail
shopt -s nullglob

if [[ -z ${STORED:-} ]]; then
  echo "::error::the Playwright report was not uploaded: both uploads failed and the store holds no copy named after it"
  exit 1
fi

# The glob is the workflow's own path, expanded here as upload-artifact expands it.
# shellcheck disable=SC2206
matched=($REPORT_PATH)
folders=()
for folder in "${matched[@]}"; do [[ -d $folder ]] && folders+=("${folder%/}"); done
if (( ${#folders[@]} == 0 )); then
  echo "::error::the Playwright report's folder $REPORT_PATH is gone, so the stored copy cannot be checked"
  exit 1
fi
if (( ${#folders[@]} == 1 )); then
  root=${folders[0]}
else
  root=$(dirname "${folders[0]}")
  for folder in "${folders[@]}"; do
    [[ $(dirname "$folder") == "$root" ]] || { echo "::error::the report's folders $REPORT_PATH share no one parent"; exit 1; }
  done
fi

# Each file as `<sha256>  <path under the root>`, sorted. Written to a file, so a scan or a hash that fails ends the script
# (set -e) instead of leaving a shorter list that could compare equal.
listing() {
  local base=$1 out=$2; shift 2
  (cd "$base" && find "$@" -type f -not -path '*/.*' -print0 | sort -z | xargs -0 -r sha256sum --) > "$out"
}
work=$(mktemp -d)
names=()
for folder in "${folders[@]}"; do names+=("${folder#"$root"}"); done
names=("${names[@]#/}")
[[ -z ${names[0]} ]] && names=(.)
listing "$root" "$work/report" "${names[@]}"
listing "$STORED" "$work/stored" .
# find prints `./x` for the root itself and `html/x` for named folders; both are the path under the root.
sed -i 's#  \./#  #' "$work/report" "$work/stored"
sort -o "$work/report" "$work/report"
sort -o "$work/stored" "$work/stored"

if ! cmp -s "$work/report" "$work/stored"; then
  echo "::error::the store holds a Playwright report under this name that is not this attempt's: it was left as it is, and this report was not uploaded"
  diff "$work/report" "$work/stored" | head -n 20 || true
  exit 1
fi
echo "the first upload had stored the report before its answer was lost; the stored copy is this attempt's, file for file"
