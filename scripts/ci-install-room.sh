#!/usr/bin/env bash
# The install lane's floor measured on a CI runner (#3681): the `install-room` job, run by hand, runs one complete
# sampled `./ci.sh install` (scripts/install-lane-room.mjs judges the sample). Two runs in a cloud session ran out of
# disk with areas still to go (35.3 GiB used, #3681), so the run goes where a runner has the most room.
#
#   place   moves the host Docker's data and a copy of the checkout onto the runner's emptiest disk, and prints
#           `dir=<the copy>` for GITHUB_OUTPUT. The lane's checkout, work folder and Docker then share one disk, as in a
#           cloud session, so a backup the proof writes in the checkout is counted as the images are. The host's own
#           image store is left as the runner has it: the host's builds and pulls finish before `room`, and what the run
#           takes is the machine's (its containerd store, in a volume under the data root) and the checkout's.
set -euo pipefail

free_kb() { df -Pk "$1" | awk 'NR == 2 {print $4}'; }
device() { df -P "$1" | awk 'NR == 2 {print $1}'; }

case "${1:-}" in
 place)
  dir=$GITHUB_WORKSPACE disk=/
  if mountpoint -q /mnt && [[ $(device /mnt) != "$(device /)" ]] && (( $(free_kb /mnt) > $(free_kb /) )); then
    disk=/mnt dir=/mnt/lane
  else
    # The toolchains this job never uses, on the one disk the run then has.
    sudo rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /usr/local/.ghcup /opt/hostedtoolcache/CodeQL
  fi
  data=${disk%/}/docker
  sudo mkdir -p "$data"
  config=/etc/docker/daemon.json
  current=$(sudo cat "$config" 2> /dev/null || echo '{}')
  jq --arg data "$data" '. + {"data-root": $data}' <<< "$current" | sudo tee "$config" > /dev/null
  sudo systemctl restart docker
  for _ in $(seq 1 60); do docker info > /dev/null 2>&1 && break; sleep 1; done
  docker info > /dev/null || { echo "the host Docker did not start again with its data in $data" >&2; exit 1; }
  if [[ $dir != "$GITHUB_WORKSPACE" ]]; then
    sudo mkdir -p "$dir"; sudo chown "$(id -u):$(id -g)" "$dir"
    cp -a "$GITHUB_WORKSPACE/." "$dir/"
  fi
  df -h / /mnt 2> /dev/null >&2 || true
  echo "the host Docker keeps its data in $(docker info --format '{{.DockerRootDir}} ({{.Driver}})'), the lane runs in $dir" >&2
  echo "dir=$dir"
  ;;
 *) echo 'usage: scripts/ci-install-room.sh place' >&2; exit 2;;
esac
