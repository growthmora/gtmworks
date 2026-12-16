#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# The isolated Docker machine an install area runs on, and the images it runs from a registry, listed once (#608):
# `./ci.sh install` loads them into its machine from the host; CI's machine pulls them itself, all of them before any
# area runs (`pull`, #3572). Those pulls stay: on run 45462476927 a pull-through mirror kept in the Actions cache served
# them in 103 s against 106 s from Docker Hub, because the time is the machine unpacking the layers, not their download,
# and restoring the mirror cost 20–27 s more.
#   images   every image the install proof pulls: the compose file, the Engine template, the fixed older releases' own
#            mailbox, the app's build bases and the checks' helper images
#   start    start the machine on 127.0.0.1:2375, removing what an earlier run on a reused runner left first; it reads
#            Docker Hub through Google's mirror for availability, not speed (#3159), unlike the cache rejected above
#   load     load the run's app and work sandbox images, which the job downloaded into RUNNER_TEMP, into the machine
#   pull     pull every Docker Hub image the list names into the machine before any area starts, each tried again after
#            a pause when refused (#3572)
#   stop     remove the machine, whatever of it is there
machine=tcp://127.0.0.1:2375

# The fixed older releases the update areas install start one image this release does not: their mailbox, which the
# installs they make run (#956). Their commits are fixed and a fast job's checkout is shallow, so its pinned reference
# is named here rather than read from history.
older_release_images='axllent/mailpit:v1.27.10@sha256:b1f1be18af530d939a11ee8820b379e0c88eeec204d904bfad68862adced3a5a'

images() {
  { grep -h -E '^[[:space:]]*image:' docker-compose.install.yml scripts/engine-template.yml | awk '{print $2}' | grep -v -E '^gtmworks-(plan-board-)?local' | grep -v '\$'
    printf '%s\n' "$older_release_images"
    # The app's base images, and the Plan board Add-on's, which every source install builds (#1366).
    awk '/^FROM/ && $2 ~ /[:@]/ {print $2}' Dockerfile addons/plan-board/Dockerfile
    # The checks' helper images, pinned by digest where scripts/ci-install-lib.sh names each once (#3164).
    sed -n -E "s/^[a-z]+_image='([^']+@sha256:[a-f0-9]{64})'$/\1/p" scripts/ci-install-lib.sh
    # The helpers install.sh and get.sh run on an install, as they name them: pinned by digest there too (#3186), so a bare tag
    # here fails the digest test.
    grep -o -h -E '(alpine|node):[0-9][0-9a-z.-]*(@sha256:[a-f0-9]{64})?' scripts/install.sh scripts/get.sh
    # The browser image (not Docker Hub's) one check runs.
    grep -o -h -E 'mcr\.microsoft\.com/playwright:[^ "]+' scripts/ci-install-check.sh || true; } | sort -u
}

# A removal of nothing is no failure.
stop() { docker rm -fv install-docker > /dev/null 2>&1 || true; }

# The machine's own image, pinned by digest (#3164): read through mirror.gcr.io first, as CI's builder and emulator images
# are (#2817), so a Docker Hub outage does not fail every install area before the machine exists; Docker Hub by the same
# digest, so the same bytes, when the mirror cannot answer.
machine_image='docker:28.5.1-dind@sha256:ea9d20492ca1caaaba78e68453433895d256173c79281756e88b745647fcbcfd'

# The machine reads Docker Hub through Google's mirror of it, as CI's builders do (#2817): Docker Hub answered 502 to its
# pull of the pinned proxy image on run 49057692723 (#3159). The mirror serves the same bytes by the same digest, and the
# daemon falls back to Docker Hub for an image the mirror cannot serve.
start() {
  stop
  local image="mirror.gcr.io/library/$machine_image"
  docker pull -q "$image" > /dev/null || image=$machine_image
  docker run -d --privileged --name install-docker \
    -e DOCKER_TLS_CERTDIR= -p 127.0.0.1:2375:2375 \
    -v "$PWD:$PWD" "$image" --registry-mirror=https://mirror.gcr.io > /dev/null
  for _ in $(seq 1 60); do docker --host "$machine" info > /dev/null 2>&1 && break; sleep 1; done
  docker --host "$machine" info > /dev/null || { echo 'install check failed: DinD readiness' >&2; exit 1; }
}

# Every Docker Hub image `images` lists, pulled into the machine at once before any area runs (#3572): on run 49889974857
# Docker Hub refused every anonymous pull for a few minutes ('incorrect username or password', then 'too many failed
# login attempts'), the mirror did not serve those digests, and each of the twenty install areas failed on the first
# image it pulled once, mid-area. An image pulled here is held by its pinned digest, so the areas' own runs, compose and
# install.sh (pull_unless_held) do not ask a registry for it again. Each pull is tried five times, the pause growing by
# INSTALL_PULL_PAUSE seconds (20) each time, about three minutes in all. The browser image is Microsoft's registry's,
# not Docker Hub's, and only two checks run it: it stays pulled where they run.
pull_attempts=5
pull_one() {
  local image=$1 attempt
  for attempt in $(seq 1 "$pull_attempts"); do
    docker --host "$machine" pull -q "$image" > /dev/null && return 0
    (( attempt == pull_attempts )) || sleep $(( attempt * ${INSTALL_PULL_PAUSE:-20} ))
  done
  echo "install machine: $image was not pulled after $pull_attempts attempts" >&2
  return 1
}
pull() {
  local list image pids=() status=0 pid
  # The list read first, so a list that could not be read fails here rather than pulling nothing.
  list=$(images | grep -v '^mcr\.microsoft\.com/') && [[ -n $list ]] || { echo 'install machine: no image to pull was listed' >&2; return 1; }
  while IFS= read -r image; do
    pull_one "$image" & pids+=("$!")
  done <<< "$list"
  for pid in "${pids[@]}"; do wait "$pid" || status=1; done
  return "$status"
}

# The images the run's image job made (#403, #2485), loaded at once, the app image under the tag the compose file's `web`
# service names (#411), read from it, so a tag change there is the one place to make it: a hard-coded tag would leave
# the install building its own image silently. The work sandbox image keeps the tag a source install's work sandbox
# names (scripts/install.sh work_sandbox_tag), so the install builds no sandbox image either. Both loads end before
# this does, so a failed one leaves no other still loading, and nothing is tagged: a download that ended early leaves a
# cut-short archive (#3293), which the install machine action's checked download (#3305) catches before this load.
load() {
  local web_image app sandbox status=0
  web_image=$(sed -n '/^  web:$/,/^  [a-z]/s/^    image: //p' docker-compose.install.yml | head -n 1)
  docker --host "$machine" load --input "$RUNNER_TEMP/gtmworks-image.tar" & app=$!
  docker --host "$machine" load --input "$RUNNER_TEMP/gtmworks-sandbox-image.tar" & sandbox=$!
  wait "$app" || status=$?
  wait "$sandbox" || status=$?
  (( status == 0 )) || return "$status"
  docker --host "$machine" tag gtmworks:ci "$web_image"
}

case ${1:-} in
 images) images ;;
 start) start ;;
 load) load ;;
 pull) pull ;;
 stop) stop ;;
 *) echo 'usage: scripts/ci-install-machine.sh images | start | load | pull | stop' >&2; exit 2;;
esac
