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
#            and every registry with no account, it and the job's later steps (#3585)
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
#
# Every registry is read with no account (#3585): the Docker command hands its login to the daemon with each pull, and
# the machine's daemon offers it to the mirror too. A Docker Hub login the runner held and the Hub refused failed every
# install area: the mirror answered `unauthorized: authentication failed`, the daemon fell through to Docker Hub, which
# answered `incorrect username or password` and then locked the runner's address out. The images are public, so start
# points DOCKER_CONFIG at an empty folder for its own pulls and, through GITHUB_ENV, for the job's later steps, as
# release.yml's public-image check does; the command plugins (compose) the login's folder held are kept by a link.
no_account() {
  local own=${DOCKER_CONFIG:-$HOME/.docker} config=$RUNNER_TEMP/docker-no-account
  mkdir -p "$config"
  [[ -e $config/cli-plugins || ! -d $own/cli-plugins ]] || ln -s "$own/cli-plugins" "$config/cli-plugins"
  export DOCKER_CONFIG=$config
  [[ -z ${GITHUB_ENV:-} ]] || printf 'DOCKER_CONFIG=%s\n' "$config" >> "$GITHUB_ENV"
}

start() {
  no_account
  stop
  local image="mirror.gcr.io/library/$machine_image"
  docker pull -q "$image" > /dev/null || image=$machine_image
  docker run -d --privileged --name install-docker \
    -e DOCKER_TLS_CERTDIR= -p 127.0.0.1:2375:2375 \
    -v "$PWD:$PWD" "$image" --registry-mirror=https://mirror.gcr.io > /dev/null
  for _ in $(seq 1 60); do docker --host "$machine" info > /dev/null 2>&1 && break; sleep 1; done
  docker --host "$machine" info > /dev/null || { echo 'install check failed: DinD readiness' >&2; exit 1; }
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
 stop) stop ;;
 *) echo 'usage: scripts/ci-install-machine.sh images | start | load | stop' >&2; exit 2;;
esac
