#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# The isolated Docker machine an install area runs on, and the images it runs from a registry, listed once (#608):
# `./ci.sh install` loads them into its machine from the host; CI's machine pulls them itself. Those pulls stay: on
# run 45462476927 a pull-through mirror kept in the Actions cache served them in 103 s against 106 s from Docker Hub,
# because the time is the machine unpacking the layers, not their download, and restoring the mirror cost 20–27 s more.
#   client   print DOCKER_CONFIG for an empty Docker client configuration, which the job's environment takes before the
#            machine starts: the client holds no account, so the mirror and Docker Hub serve its pulls anonymously (#3571)
#   images   every image the install proof pulls: the compose file, the Engine template, the fixed older releases' own
#            mailbox, the app's build bases and the checks' helper images
#   start    start the machine on 127.0.0.1:2375, removing what an earlier run on a reused runner left first; it reads
#            Docker Hub through Google's mirror for availability, not speed (#3159), unlike the cache rejected above
#   pull     pull on this host each image given that it lacks, Docker Hub's through mirror.gcr.io (`./ci.sh install`, #3624),
#            and print the reference of each to save into the lane's machine (#3636)
#   fill     pull on the machine each Docker Hub image of the list, each tried again after a wait when its pull fails (#3654)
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
    grep -o -h -E '(alpine|node|ghcr\.io/restic/restic):[0-9][0-9a-z.-]*(@sha256:[a-f0-9]{64})?' scripts/install.sh scripts/get.sh
    # The browser image (not Docker Hub's) one check runs.
    grep -o -h -E 'mcr\.microsoft\.com/playwright:[^ "]+' scripts/ci-install-check.sh || true; } | sort -u
}

# The machine's Docker client holds no account (#3571). On run 49889974857 the runner's client sent Docker Hub an account it
# refused ("incorrect username or password", then "too many failed login attempts"), and the daemon handed the mirror the
# same account, which it refused too ("authentication failed"), so every install area failed on its first pull. Every
# image the machine pulls is public, so a configuration with no account, credential store or helper is all it needs; it
# is written again on each run, so a reused runner keeps none either. It still names the runner's own plugin folder, so
# a `docker compose` installed there stays found.
client() {
  local dir="$RUNNER_TEMP/install-docker-config"
  mkdir -p "$dir"
  printf '{"cliPluginsExtraDirs":["%s/.docker/cli-plugins"]}\n' "$HOME" > "$dir/config.json"
  printf 'DOCKER_CONFIG=%s\n' "$dir"
}

# Which images go through the mirror, written once (#3624): mirror.gcr.io mirrors Docker Hub alone, so it prints the
# mirror's reference for a Docker Hub image (no registry host before its first slash, `docker.io/` or none) and fails for
# any other registry's, such as mcr.microsoft.com. An official image sits under `library/` there, as on Docker Hub.
mirror_ref() {
  local ref=${1#docker.io/} first=${1%%/*}
  [[ $1 == */* && ( $first == *.* || $first == *:* || $first == localhost ) && $first != docker.io ]] && return 1
  [[ $ref == */* ]] || ref=library/$ref
  printf 'mirror.gcr.io/%s\n' "$ref"
}

# `./ci.sh install` pulls on this host each image its machine lacks (#3624): Docker Hub's through the mirror by the same
# reference, so the same bytes, as CI's machine reads them, because a cloud session's anonymous pulls from Docker Hub
# hit its rate limit; then tagged under the install's name without its digest (a digest is no tag's target). Docker Hub
# answers only what the mirror cannot serve. Every Docker Hub image the list holds names a tag
# (tests/ci-install-machine.test.mjs holds them to name:tag@digest).
# It prints, a line each, the reference `./ci.sh install` saves into its machine (#3636, #3641): an image pinned by
# `name:tag@digest` by its tag, first pointed at that digest here, and any other as given. A save by a digest carries no
# name, so the machine loaded it untagged and pulled the reference again from Docker Hub; the lane's machine, on the
# containerd image store, keeps the index digest of an image saved by its tag and finds it by `name:tag@digest`. (A
# classic image store finds the mirror's image by its tag alone, and asking Docker Hub for the digest would cost an
# anonymous Hub pull for a manifest.)
pull() {
  local image mirror
  for image; do
    if ! docker image inspect "$image" > /dev/null 2>&1; then
      if mirror=$(mirror_ref "$image") && docker pull -q "$mirror" > /dev/null 2>&1; then
        docker tag "$mirror" "${image%@*}"
      else
        [[ -z $mirror ]] || echo "mirror.gcr.io cannot serve $image: pulling it from Docker Hub" >&2
        docker pull -q "$image" > /dev/null
      fi
    fi
    # Only a reference with both a tag and a digest: a bare `name@digest` has no tag to save it by.
    if [[ $image == *@* && ${image%@*} =~ :[^/]+$ ]]; then
      ! docker image inspect "$image" > /dev/null 2>&1 || docker tag "$image" "${image%@*}"
      image=${image%@*}
    fi
    printf '%s\n' "$image"
  done
}

# The machine's daemon reads Docker Hub through mirror.gcr.io, and falls back to Docker Hub only when the mirror answers:
# on a timeout it does not (moby distribution/errors.go, continueOnError, returns false for a deadline, which an HTTP
# client's timeout is). On run 50019470326 the mirror's token request timed out after 15 s in the same second on two
# machines, and `docker compose up` failed install-previous-archive and install-update on the gateway's nginx (#3654).
# So the machine pulls each Docker Hub image of the list once it starts, all at once (its daemon downloads at most three
# layers at a time across them), each by the reference the install names, so the proof then finds it there, and a pull
# that fails is tried again after each wait in INSTALL_PULL_WAITS (seconds; a mirror that does not answer for a moment
# answers again). Another registry's image (the browser image only
# the proxy area runs) is not the mirror's and is left to the check that runs it.
fill() {
  local image pid pids=() status=0
  for image in $(images); do
    mirror_ref "$image" > /dev/null || continue
    pull_retried "$image" & pids+=($!)
  done
  for pid in "${pids[@]}"; do wait "$pid" || status=1; done
  return "$status"
}

pull_retried() {
  local delay pulled=false
  for delay in ${INSTALL_PULL_WAITS-20 60}; do
    docker --host "$machine" pull -q "$1" > /dev/null && { pulled=true; break; }
    echo "the machine's pull of $1 failed: pulling it again in ${delay} s" >&2
    sleep "$delay"
  done
  $pulled || docker --host "$machine" pull -q "$1" > /dev/null || { echo "install check failed: the machine could not pull $1" >&2; return 1; }
  # The fixed older releases run their helpers by tag alone (alpine:3.21, node:22.14.0-alpine3.21 in their install.sh),
  # and an image pulled by its digest carries no tag: the tag is pointed at the pinned image too, as `pull` does.
  [[ ${1%@*} == "$1" || ! ${1%@*} =~ :[^/]+$ ]] || docker --host "$machine" tag "$1" "${1%@*}"
}

# A removal of nothing is no failure.
stop() { docker rm -fv install-docker > /dev/null 2>&1 || true; }

# The machine's own image, pinned by digest (#3164): read through mirror.gcr.io first, as CI's builder and emulator images
# are (#2817), so a Docker Hub outage does not fail every install area before the machine exists; Docker Hub by the same
# digest, so the same bytes, when the mirror cannot answer.
machine_image='docker:28.5.1-dind@sha256:ea9d20492ca1caaaba78e68453433895d256173c79281756e88b745647fcbcfd'

# The machine reads Docker Hub through Google's mirror of it, as CI's builders do (#2817): Docker Hub answered 502 to its
# pull of the pinned proxy image on run 49057692723 (#3159). The mirror serves the same bytes by the same digest, and the
# daemon falls back to Docker Hub for an image the mirror answers it cannot serve, but not after a timeout: `fill` (#3654).
start() {
  stop
  local image
  image=$(mirror_ref "$machine_image")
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
 client) client ;;
 images) images ;;
 start) start ;;
 pull) shift; pull "$@" ;;
 fill) fill ;;
 load) load ;;
 stop) stop ;;
 *) echo 'usage: scripts/ci-install-machine.sh client | images | start | fill | pull IMAGE... | load | stop' >&2; exit 2;;
esac
