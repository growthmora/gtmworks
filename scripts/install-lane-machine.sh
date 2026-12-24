#!/usr/bin/env bash
# The install lane's Docker machine (`./ci.sh install`, #388, #416): one `gtmworks-install-lane` container on this host's
# Docker, with its throwaway checkout and work folder, and its removal however the run ends.
#
#   reclaim WORK          removes what an earlier run left behind: its machine, and every other work folder with its
#                         checkout and labelled machine; it runs before room, so a leftover that fills the disk is not
#                         what stops the run (#3636)
#   room [AREA [IMAGES...]]
#                         stops (exit 1) when the host's Docker has less free space than the floor, before a machine
#                         starts: whole_floor_gb for a whole run, floor_gb for one AREA; under the floor it first prunes
#                         the build cache and the lane's leftover images, all but this run's IMAGES, and reads again
#                         (#3724); with INSTALL_ROOM_SAMPLES it writes its final reading there first
#   sample FILE [once]    appends the free space where the host's Docker keeps its data to FILE every 5 s, until stopped;
#                         with once, one reading
#   note FILE WORDS...    appends one marked line to FILE: what the run is, a release it built, the machine's store, its end
#   start WORK PORT       starts this run's machine, labelled with WORK
#   remove WORK LANE_PID  the lane's EXIT trap: stops the lane's own commands, then removes this run's machine, its
#                         checkout and WORK
#   guard LANE_PID WORK   detaches from the lane and, once LANE_PID has ended, finishes what the trap could not: the
#                         cleanup of a run killed with no chance to run its trap (SIGKILL, or a tool killing the whole
#                         process tree), a machine still starting, or a host Docker that refused the trap's removal
#
# Every command here talks to this host's Docker: the lane points DOCKER_HOST at the machine only for the commands meant
# for it, never in its own shell, so a trap run at the end cannot ask the machine to remove itself (#416). The machine is
# found by this run's label, not its name, so a late guard never removes the machine of a run started after. WORK is
# removed only once Docker has listed no machine of this run: while it is there, the guard keeps trying.
set -uo pipefail
name=gtmworks-install-lane
here=$(cd "$(dirname "$0")/.." && pwd)
# The free space the lane needs where the host's Docker keeps its data before its machine starts (#3624), after the
# host's builds and pulls, which are not counted. The areas of a whole run give back none of the room they take, so a
# whole run needs more than any area alone (#3681).
# One area (`./ci.sh install <area>`): the first install takes the most of the first areas, measured on 2026-12-17 in a
# cloud session (#3631): the free space fell from 26.2 GB when `room` ran to 9.3 GB at its lowest, a drop of 16.9 GB
# (the machine's copy of every image, then the install's own containers and volumes), and the floor is that drop plus
# 5 GB. A release area alone builds an older release's image in the machine too, about 2 GB more.
floor_gb=22
# A whole run (`./ci.sh install`): every area on one machine, both fixed releases built, measured on 2026-12-24 at
# 4eb898f by the `install-lane` job (`install_room`, run 51460462782, a GitHub runner, containerd image store): the free
# space fell from 77.3 GB when `room` ran to 32.4 GB at its lowest, in the company_agents area, a drop of 44.8 GB over
# the 135 minutes of all 22 areas, and the floor is that drop plus 4 GB (`node scripts/install-lane-room.mjs`, which
# certifies a floor only from a complete run; the sample is tests/fixtures/install-room.samples).
whole_floor_gb=49
label() { printf 'gtmworks.install-lane=%s' "$1"; }

# Waits while a `docker run` is still starting this run's machine: up to $1 seconds, or as long as it takes with 0.
# pgrep reads a pattern, so the work path's own characters are escaped.
start_done() {
  local limit=$1 waited=0 starting
  starting=$(printf -- '--label %s' "$(label "$work")" | sed 's/[][\.*^$+?(){}|]/\\&/g')
  while pgrep -f -- "$starting" > /dev/null; do
    if (( limit && waited >= limit )); then return 1; fi
    sleep 1; waited=$((waited + 1))
  done
}

# Every process under $1 but this script, so the proof's areas, in subshells of their own, stop with the lane.
tree() {
  local child
  for child in $(pgrep -P "$1" 2> /dev/null); do
    [[ $child == "$$" ]] && continue
    echo "$child"; tree "$child"
  done
}
running() { local p; for p in "$@"; do [[ $(ps -o stat= -p "$p" 2> /dev/null) =~ ^[^Z] ]] && return 0; done; return 1; }
stop_tree() { stop $(tree "$1"); }
# Stops these processes: SIGTERM, then SIGKILL for whatever is still running after 5 s, and returns once none runs (or 10 s after that).
stop() {
  local pids="$*"
  [[ -n $pids ]] || return 0
  kill -TERM $pids 2> /dev/null
  for _ in $(seq 1 20); do running $pids || return 0; sleep 0.25; done
  # Whatever ignored SIGTERM is killed, and the machine is removed only once none of them runs.
  kill -KILL $pids 2> /dev/null
  # For at most 10 s more: a PID the system has since given to another process would otherwise hold the trap open.
  for _ in $(seq 1 100); do running $pids || return 0; sleep 0.1; done
}

# True only once Docker has listed no machine of this run: a listing Docker refuses is not an empty one.
machine_gone() {
  local ids
  ids=$(docker ps -aq --filter "label=$(label "$work")" 2> /dev/null) || return 1
  [[ -z $ids ]] && return 0
  docker rm -fv $ids > /dev/null 2>&1
  ids=$(docker ps -aq --filter "label=$(label "$work")" 2> /dev/null) || return 1
  [[ -z $ids ]]
}

remove_files() {
  git -C "$here" worktree remove --force "$work/src" > /dev/null 2>&1 || true
  rm -rf "$work" 2> /dev/null || true
  # On rootful Docker the proof's containers leave files of root's in the checkout, which this user cannot remove: a
  # container of the machine's image, already on this host, removes them.
  if [[ -e $work ]]; then
    docker run --rm --entrypoint rm -v "$work:$work" docker:28.5.1-dind -rf "$work" > /dev/null 2>&1 || true
    rm -rf "$work" 2> /dev/null || true
  fi
  git -C "$here" worktree prune > /dev/null 2>&1 || true
}

case "${1:-}" in
 reclaim)
  # One install lane at a time on this machine: a machine an interrupted run left behind is removed, and so is every
  # earlier run's work folder with its checkout and labelled machine, also one a guard gave up on.
  this=$2
  docker rm -fv "$name" > /dev/null 2>&1 || true
  for work in "$(dirname "$this")"/install-lane.*; do
    [[ -d $work && $work != "$this" ]] || continue
    # A leftover Docker will not remove yet stays for the next run: it stops nothing here.
    if machine_gone; then remove_files; fi
  done
  ;;
 room)
  floor=$floor_gb
  [[ -n ${2:-} ]] || floor=$whole_floor_gb
  # Read where the host's Docker keeps its data; a Docker whose data this machine cannot read (in a VM of its own, as
  # Docker Desktop's is) gets a note, not a stop, since its room is not known here.
  root=$(docker info --format '{{.DockerRootDir}}' 2> /dev/null) || root=
  read_free() { free_kb=; [[ -z $root ]] || free_kb=$(df -Pk "$root" 2> /dev/null | awk 'NR == 2 {print $4}'); }
  read_free
  if [[ ! $free_kb =~ ^[0-9]+$ ]]; then
    echo "the install lane cannot read the free space where this host's Docker keeps its data (${root:-unknown}): it needs ${floor} GB there" >&2
    exit 0
  fi
  # Under the floor, the lane first frees what is its own to free (#3724): the BuildKit cache its builds filled, and the
  # images an earlier run built and left, its fixed releases and pair candidates, never one this run loads (IMAGES).
  # Then it reads the free space again. A sampled run frees nothing once its sampling has begun (#3681): room it gave
  # back under the sampler would hide the drop the floor is measured from.
  freed_kb=0
  if (( free_kb < floor * 1024 * 1024 )) && ! { [[ -n ${INSTALL_ROOM_SAMPLES:-} ]] && grep -qs '^[0-9]* free ' "$INSTALL_ROOM_SAMPLES"; }; then
    before=$free_kb keep=" ${*:3} " leftovers=()
    docker builder prune -af > /dev/null 2>&1 || true
    for repo in gtmworks-release gtmworks-pair-candidate; do
      for ref in $(docker image ls --format '{{.Repository}}:{{.Tag}}' "$repo" 2> /dev/null); do
        [[ $ref == *:\<none\> || $keep == *" $ref "* ]] || leftovers+=("$ref")
      done
    done
    (( ${#leftovers[@]} == 0 )) || docker rmi "${leftovers[@]}" > /dev/null 2>&1 || true
    read_free
    [[ $free_kb =~ ^[0-9]+$ ]] || free_kb=$before
    (( free_kb <= before )) || freed_kb=$((free_kb - before))
  fi
  [[ -z ${INSTALL_ROOM_SAMPLES:-} ]] || printf '%s room %s\n' "$(date +%s)" "$free_kb" >> "$INSTALL_ROOM_SAMPLES"
  free_gb=$((free_kb / 1024 / 1024))
  if (( free_kb < floor * 1024 * 1024 )); then
    freed=$(awk -v kb="$freed_kb" 'BEGIN { printf "%.1f", kb / 1024 / 1024 }')
    echo "the install lane needs ${floor} GB free where this host's Docker keeps its data ($root), which has ${free_gb} GB after it freed ${freed} GB of its own build cache and leftover images: free more, then run it again" >&2
    exit 1
  fi
  ;;
 sample)
  # The measurement of the floor (#3681, scripts/install-lane-room.mjs): the free space where the host's Docker keeps its
  # data, in kB, every 5 s. A reading df cannot give is written as such, never as a number.
  file=$2
  root=$(docker info --format '{{.DockerRootDir}}' 2> /dev/null) || root=
  while :; do
    free_kb=
    [[ -z $root ]] || free_kb=$(df -Pk "$root" 2> /dev/null | awk 'NR == 2 {print $4}')
    printf '%s free %s\n' "$(date +%s)" "${free_kb:-unread}" >> "$file"
    [[ ${3:-} != once ]] || break
    sleep 5
  done
  ;;
 note)
  file=$2; shift 2
  printf '%s %s\n' "$(date +%s)" "$*" >> "$file"
  ;;
 start)
  work=$2 port=$3
  # The cleanup finds a start still in progress and the lane's own commands with pgrep: without it no machine starts.
  command -v pgrep > /dev/null || { echo 'the install lane needs pgrep (procps) to remove its Docker machine: install it first' >&2; exit 1; }
  # The machine's Docker trusts this machine's extra CA too, beside its own roots, when NODE_EXTRA_CA_CERTS names one: a
  # cloud session's network re-signs every TLS connection, a pull of a pinned digest's among them (#562).
  ca=()
  if [[ -n ${NODE_EXTRA_CA_CERTS:-} && -f $NODE_EXTRA_CA_CERTS ]]; then
    # By its absolute path: Docker reads a bare name such as ca.pem as a named volume, not this file.
    ca=(-v "$(realpath "$NODE_EXTRA_CA_CERTS"):/etc/gtmworks-extra-ca/extra.crt:ro" -e SSL_CERT_DIR=/etc/ssl/certs:/etc/gtmworks-extra-ca)
  fi
  # On the containerd image store (#3641): a classic store keeps no digest for a loaded image, so the install's
  # `name:tag@digest` references were each pulled from Docker Hub again; this store keeps the index digest of an image
  # saved by its tag (scripts/ci-install-machine.sh pull prints each so), and finds it by that digest, as this host does.
  docker run -d --privileged --name "$name" --label "$(label "$work")" -e DOCKER_TLS_CERTDIR= -p "127.0.0.1:$port:2375" \
    ${ca[@]+"${ca[@]}"} -v "$work/src:$work/src" docker:28.5.1-dind --feature containerd-snapshotter > /dev/null
  ;;
 remove)
  work=$2 lane=$3
  # A signal can end the lane while `docker run` is still starting the machine: the trap waits a while for it, and a
  # machine still starting after that, or one Docker would not remove, is left with WORK to the guard.
  if start_done "${INSTALL_LANE_START_WAIT:-60}"; then
    stop_tree "$lane"
    for _ in 1 2 3; do machine_gone && { remove_files; exit 0; }; sleep 1; done
  fi
  echo "the install lane's Docker machine is not removed yet: a guard goes on removing it once this run has ended" >&2
  ;;
 sweep)
  # The guard's part, once the lane has ended: nothing to do when the trap removed WORK; otherwise wait for a machine
  # still starting, then try every few seconds until Docker lists none, for at most an hour (a host Docker that answers
  # no listing for that long); after that the next run's start removes what is left.
  work=$2 group=${3:-}
  [[ -d $work ]] || exit 0
  # The guard waits for a start as long as its `docker run` runs, so the machine it makes is removed here too.
  start_done 0
  # A lane killed alone leaves its proof running, no longer under it but still in its process group: that group stops
  # before its machine and checkout go.
  [[ -z $group ]] || stop $(pgrep -g "$group" 2> /dev/null)
  for _ in $(seq 1 720); do machine_gone && { remove_files; exit 0; }; sleep 5; done
  ;;
 guard)
  pid=$2 work=$3
  # Out of the lane's session and process tree, so whatever kills the lane does not reach the guard. It also ends once
  # the work folder is gone, which the trap's removal does last, so a lane PID taken by another process keeps no guard.
  # The lane's process group is the guard's to stop only when the lane leads it, as a command run from a terminal does;
  # a group the lane only joined is its caller's.
  group=$(ps -o pgid= -p "$pid" 2> /dev/null | tr -d ' ')
  [[ $group == "$pid" ]] || group=
  watch="while kill -0 $pid 2> /dev/null && [ -d $(printf %q "$work") ]; do sleep 1; done; exec bash $(printf %q "$0") sweep $(printf %q "$work") $group"
  if command -v setsid > /dev/null; then setsid -f bash -c "$watch" < /dev/null > /dev/null 2>&1
  else perl -MPOSIX -e 'fork and exit; POSIX::setsid() or die "setsid: $!"; exec @ARGV' bash -c "$watch" < /dev/null > /dev/null 2>&1
  fi
  ;;
 *) echo 'usage: scripts/install-lane-machine.sh reclaim WORK | room [AREA [IMAGES...]] | sample FILE [once] | note FILE WORDS... | start WORK PORT | remove WORK LANE_PID | sweep WORK [LANE_GROUP] | guard LANE_PID WORK' >&2; exit 2;;
esac
