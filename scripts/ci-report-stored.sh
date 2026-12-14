#!/usr/bin/env bash
# Whether the Playwright report the artifact store holds is this attempt's own (#3211), read by the last step of
# .github/actions/upload-playwright-report when both uploads failed: the first may have committed before its answer was
# lost. REPORT_PATH is the report's folder or glob of folders on this runner; STORED is the folder the stored copy was read
# back into, empty when the store holds none. The copy counts only when it holds exactly the report's files, byte for byte
# (compared by content, as upload-artifact stores them relative to the folders' common parent and leaves hidden files out).
set -euo pipefail
shopt -s nullglob

if [[ -z ${STORED:-} ]]; then
  echo "::error::the Playwright report was not uploaded: both uploads failed and the store holds no copy named after it"
  exit 1
fi

digests() { find "$@" -type f -not -path '*/.*' -exec sha256sum {} + | cut -d ' ' -f 1 | sort; }
# The glob is the workflow's own path, expanded here as upload-artifact expands it.
# shellcheck disable=SC2206
matched=($REPORT_PATH)
folders=()
for folder in "${matched[@]}"; do [[ -d $folder ]] && folders+=("$folder"); done
if (( ${#folders[@]} == 0 )); then
  echo "::error::the Playwright report's folder $REPORT_PATH is gone, so the stored copy cannot be checked"
  exit 1
fi
if [[ $(digests "${folders[@]}") != "$(digests "$STORED")" ]]; then
  echo "::error::the store holds a Playwright report under this name that is not this attempt's: it was left as it is, and this report was not uploaded"
  exit 1
fi
echo "the first upload had stored the report before its answer was lost; the stored copy is this attempt's, file for file"
