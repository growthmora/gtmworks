#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# The isolated Docker machine an install area runs on, and the images it runs from a registry, listed once (#608):
# `./ci.sh install` loads them into its machine from the host; CI's machine pulls them itself. Those pulls stay: on
# run 45462476927 a pull-through mirror kept in the Actions cache served them in 103 s against 106 s from Docker Hub,
# because the time is the machine unpacking the layers, not their download, and restoring the mirror cost 20–27 s more.
#   images   every image the install proof pulls: the compose file, the Engine template, the fixed older releases' own
#            mailbox, the app's build bases and the checks' helper images
#   start    start the machine on 127.0.0.1:2375, removing what an earlier run on a reused runner left first; it reads
#            Docker Hub through Google's mirror for availability, not speed (#3159), unlike the cache rejected above
#   pull     pull the listed Docker Hub images onto the machine before the area starts, each tried again over minutes
#            (#3566), so no `docker run` or `compose up` of the area is the one pull a registry refuses
#   load     load the run's app and work sandbox images, which the job downloaded into RUNNER_TEMP, into the machine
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
    -v "$PWD:$PWD" "$image" --registry-mirror=https://mirror.gcr.io --debug > /dev/null
  for _ in $(seq 1 60); do docker --host "$machine" info > /dev/null 2>&1 && break; sleep 1; done
  docker --host "$machine" info > /dev/null || { echo 'install check failed: DinD readiness' >&2; exit 1; }
}

# Every install area failed within one minute of run 49889974857 (#3566): Docker Hub refused every anonymous pull
# (`toomanyrequests`, `unauthorized`) while the mirror served none either, and the machine pulled each image once, the
# first time an area's `docker run` or `compose up` named it. The runs before and after it passed. So the machine gets
# every Docker Hub image the proof runs (the mirror and Docker Hub, as the daemon reads them) before the area starts,
# all at once, each tried again after waits that add up to four and a half minutes; an image no try got fails the step
# by its name, once the others have ended. The time is the pulls the area made anyway: it pulls nothing again. The
# browser image is not Docker Hub's and only one check runs it; it is pulled as before, when that check needs it.
# The daemon runs with --debug (start), so a pull no try got prints what the machine itself was answered: the daemon
# shows only Docker Hub's error, after the mirror's attempt, which on run 49889974857 ended within 340 ms unseen.
pull_waits='10 20 40 80 120'
pull_one() {
  local delay
  for delay in $pull_waits ''; do
    docker --host "$machine" pull -q "$1" > /dev/null && return 0
    [ -n "$delay" ] || break
    echo "the pull of $1 was refused; trying again in ${delay}s" >&2
    sleep "$delay"
  done
  echo "the machine's registry lines for ${1%%[:@]*}:" >&2
  docker logs install-docker 2>&1 | grep -F "${1%%[:@]*}" | grep -i -E 'mirror|registry|error|status' | tail -n 20 >&2 || true
  echo "install check failed: pull $1" >&2
  return 1
}
pull() {
  local image pids=() status=0
  for image in $(images | grep -v -E '^[a-z0-9.-]+\.[a-z]+(:[0-9]+)?/'); do
    pull_one "$image" & pids+=("$!")
  done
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
 pull) pull ;;
 load) load ;;
 stop) stop ;;
 *) echo 'usage: scripts/ci-install-machine.sh images | start | pull | load | stop' >&2; exit 2;;
esac
