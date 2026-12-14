#!/usr/bin/env bash
# The run's image archives travel from the `image` job to the jobs that load them as artifacts (#403, #2485). On run
# 49152883825 `actions/download-artifact` ended its step with success while the app image's archive was cut short, and 27
# jobs failed at `docker load` with "unexpected EOF" (#3305). So the image job writes each archive's sha256 here, and
# .github/actions/download-archive checks it after each download and downloads again when it does not match.
#
#   bash scripts/ci-archive.sh digest <file>          the archive's sha256
#   bash scripts/ci-archive.sh check <file> <sha256>  0 when the archive is the one the image job wrote; otherwise a
#                                                     sentence on stderr, the short file removed, and 1
set -euo pipefail

case "${1:-}" in
  digest)
    sha256sum "$2" | cut -d' ' -f1
    ;;
  check)
    file=$2 expected=${3:-}
    name=$(basename "$file")
    if [[ -z $expected ]]; then
      echo "$name has no digest to be checked against: the image job wrote none." >&2
      exit 1
    fi
    if [[ ! -f $file ]]; then
      echo "$name was not downloaded." >&2
      exit 1
    fi
    actual=$(sha256sum "$file" | cut -d' ' -f1)
    if [[ $actual != "$expected" ]]; then
      echo "$name is $(stat -c %s "$file") bytes, and its sha256 is $actual, not the $expected the image job wrote: the download was cut short or changed." >&2
      rm -f "$file"
      exit 1
    fi
    ;;
  *)
    echo 'usage: bash scripts/ci-archive.sh digest <file> | check <file> <sha256>' >&2
    exit 2
    ;;
esac
