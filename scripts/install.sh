#!/bin/sh
set +x
set -eu
# Read the function before an update replaces this script on disk.
main() {
# A release's install script names its image by digest (scripts/release-assets.mjs) and sits beside its compose file;
# in a source checkout this stays empty and the image is built from the checkout. The work sandbox image every Company's
# sandbox runs (#392, ADR 0059) is named the same way: a release's pinned one, or one this checkout builds.
release_image=
sandbox_image=
if [ -n "$release_image" ]; then cd "$(dirname "$0")"; else cd "$(dirname "$0")/.."; fi
umask 077
# The install is one user's: whoever ran the first install, which made .install.lock. Run as anyone else, root with sudo
# above all, this would leave files that user cannot read, and every later run of theirs would fail (scripts/get.sh
# own_files, which also gives back what an earlier run took).
if installed_by=$(stat -c %u .install.lock 2> /dev/null) && [ -n "$installed_by" ] && [ "$installed_by" != "$(id -u)" ]; then
  installed_by=$(id -nu "$installed_by" 2> /dev/null || printf '%s' "$installed_by")
  echo "The gtmworks install in $PWD belongs to $installed_by, and this was run as $(id -nu 2> /dev/null || id -u): it would leave files that $installed_by cannot read. Nothing was changed. Run it as $installed_by." >&2
  exit 1
fi
# One install at a time, held on a file descriptor of .install.lock: the kernel releases it when this process ends,
# however it ends, so a lock file left by an install that was killed is held by no one and never blocks the next run,
# and an install that is still running keeps it, so it is never taken over. `.install-lock/` is this run's scratch
# folder, made under the lock and removed on exit, all but the snapshot an update kept (clear_lock_folder, #3358); the
# lock file itself is never removed, so every run opens the same one.
command -v flock > /dev/null 2>&1 || {
  echo 'The installer needs flock to run one install at a time. It comes with util-linux, which nearly every Linux install has; install it, then run this again.' >&2
  exit 1
}
# The scratch folder .install-lock goes at the start and the end of every run, all but the snapshot an update keeps
# before anything replaces its files (#554) when this run is told to keep it (#3358): an update killed hard leaves the
# release that serves there, and every run that is not an update or an install (the updater's tick, a backup, a Company
# added) leaves it as it is, so the update run after it keeps the release its Engines run instead of taking the files the
# killed one left.
# shortcut: an update or an install run drops it even when it fails, so one that dies before keep_previous_engine reads
# it leaves the files on disk to the next run's refusal (refuse_plugin_not_one_release), not to that snapshot.
clear_lock_folder() {
  if [ "${1:-}" = keep ] && [ -d .install-lock/previous-engine ]; then
    find .install-lock -mindepth 1 -maxdepth 1 ! -name previous-engine -exec rm -rf {} + || return 1
    mkdir -p .install-lock
    return 0
  fi
  rm -rf .install-lock
}
# A source update hands its run to the installer it downloaded (below): that installer inherits the lock on descriptor 9
# and this run's scratch folder, which holds the previous release's Engine files.
if [ "${GTMWORKS_UPDATE_DOWNLOADED:-}" = 1 ] && flock -n 9 2> /dev/null; then
  mkdir -p .install-lock
else
GTMWORKS_UPDATE_DOWNLOADED=
# The updater's minute tick runs `disks` (below) under this lock, which it holds for a moment even when it finds nothing to
# do (#904). Any other run waits up to this many seconds for the lock before it refuses, so running the install line again
# never meets a tick; an install that runs longer still keeps it, so two installs never run at once. The tick itself never
# waits: while a person's install holds the lock it skips to the next minute. A run that could not take the lock exits 75
# (EX_TEMPFAIL), a status none of the installer's own refusals uses otherwise: the updater leaves a request it meets with
# that status waiting (#1596).
install_lock_wait=60
exec 9>.install.lock
flock -n 9 || { [ "${1:-}" != disks ] && [ "${1:-}" != images ] && echo "Waiting up to $install_lock_wait seconds for the updater's check or another install step to finish..." \
  && flock -w "$install_lock_wait" 9; } || { echo 'Another install is running: wait for it to finish, then run this again.' >&2; exit 75; }
# shortcut: an installer from before #67 locks with the folder and its owner file, not flock; while one still runs it keeps
# its folder. Remove this once no install can still run a pre-#67 installer.
old_pid=; if [ -f .install-lock/owner ]; then read -r _ old_pid _ < .install-lock/owner || true; fi
case "$old_pid" in ''|*[!0-9]*) ;; *) if kill -0 "$old_pid" 2> /dev/null; then echo 'Another install is running (or remove stale .install-lock).' >&2; exit 75; fi;; esac
clear_lock_folder keep || exit 1
mkdir -p .install-lock
fi
resume=no
# Whether the backup before a drop stopped what serves (backup_before_drop): it starts again however the run ends.
backup_stopped=no
worker_stopped=no
leave_stopped=
# The Engines that started in this run; a failed run rejoins only their networks after it starts the worker again (#1056).
started_engines=
# Whether this run puts the previous release's Engine files back if it fails (#554): `kept` from when an update kept
# them, `rollback` while its Engines start (a rollback puts them back first), and empty once every Engine started from
# this release's files, or for any other run.
engine_files=
# The app and work sandbox images an update replaces (#2110), as the release it ran before this one named them: kept by
# the clean-up at the end, and the app one also by a go-back.
previous_release_image=
previous_sandbox_image=
# The staging volume a backup copies the install into before it compresses it (#3079, backup_archive), and the two acts
# the exit handler needs from it, defined before it so an exit from any point can run them.
backup_staging=gtmworks-install-backup
# The megabytes a backup leaves free on each disk it writes, for the database and the Engines that go on writing. Tests
# only: GTMWORKS_BACKUP_SPARE names another number.
backup_spare=${GTMWORKS_BACKUP_SPARE:-1024}
backup_staged=
# Every container .install-paused names runs again; the file goes once each one does.
backup_release() {
  [ -f .install-paused ] || return 0
  released=0
  while read -r container; do
    [ -n "$container" ] || continue
    if paused=$(docker inspect -f '{{.State.Paused}}' "$container" 2> /dev/null); then
      [ "$paused" != true ] || docker unpause "$container" > /dev/null || released=1
    else
      # A container that is gone holds nothing; one whose state Docker cannot tell keeps the file, so a later run tries
      # again.
      gone=$(docker ps -aq --filter "id=$container") && [ -z "$gone" ] || released=1
    fi
  done < .install-paused
  [ "$released" -eq 0 ] || return 1
  rm -f .install-paused
}
# A container this run stops by name stays stopped when the machine loses its power: Docker starts again after it what
# ran, and never what was told to stop. So each is named in .install-stopped before it stops, and the next run of the
# installer (the updater's minute tick runs one) starts whatever is still named there. Lost were the worker, in an update
# cut off while the Engines started, and the whole install, in a backup that could not pause it.
note_stopped() { for ns_container in "$@"; do printf '%s\n' "$ns_container" >> .install-stopped || return 1; done; }
start_stopped() {
  [ -f .install-stopped ] || return 0
  ss_left=0
  while read -r ss_container _; do
    [ -n "$ss_container" ] || continue
    # `connections` is no container: the database that serves was closed to others for the moment a copy took its place
    # (scripts/get.sh restore_database).
    if [ "$ss_container" = connections ]; then
      echo 'alter database postgres allow_connections true;' | compose exec -T db psql -X -q -U supabase_admin -d template1 > /dev/null 2>&1 || ss_left=1
    elif ss_running=$(docker inspect -f '{{.State.Running}}' "$ss_container" 2> /dev/null); then
      [ "$ss_running" = true ] || docker start "$ss_container" > /dev/null 2>&1 || ss_left=1
    else
      # One made again since is gone, and what took its place was started; one Docker cannot tell of is asked again.
      ss_gone=$(docker ps -aq --filter "id=$ss_container") && [ -z "$ss_gone" ] || ss_left=1
    fi
  done < .install-stopped
  [ "$ss_left" -eq 0 ] || return 1
  rm -f .install-stopped
}
# A backup's helper $1 that an earlier run may have left, gone, its name and its volumes free again. Docker refuses to remove
# a container it is removing already (one started with --rm that was just ended) and keeps its name until that is done, so
# it is asked again until then (#5902).
helper_gone() {
  hg_left=60
  until hg_said=$(docker rm -f "$1" 2>&1); do
    case "$hg_said" in *'already in progress'*) ;; *) hg_left=0;; esac
    [ "$hg_left" -gt 0 ] || { printf '%s\n' "$hg_said" >&2; return 1; }
    hg_left=$((hg_left-1))
    sleep 1
  done
}
# The staging volume goes once the archive is written, and whenever a run that made it ends.
backup_unstage() {
  [ "${backup_staged:-}" = yes ] || return 0
  # A helper that still reads the volume would keep it.
  [ -z "${store_used:-}" ] || helper_gone "$store_helper" || true
  docker volume rm -f "$backup_staging" > /dev/null 2>&1 || { echo "Could not remove the backup staging volume: remove it with docker volume rm $backup_staging" >&2; return 1; }
  backup_staged=
}
cleanup() {
  status=$?
  trap - EXIT
  # An answer that is not shown was being typed (ask).
  [ -z "${echo_off:-}" ] || stty echo 2> /dev/null || true
  # A backup cut off while it holds the install lets every container it held run again first (#3079).
  if [ -f .install-paused ]; then backup_release || { echo 'A container the backup held could not run again: run the install command again.' >&2; status=1; }; fi
  # A run that stopped the release that serves to back it up starts it again as it was, never recreated.
  if [ "$backup_stopped" = yes ]; then started_again || status=1; fi
  backup_unstage || true
  # Only an install that had an Engine folder before this run starts its Engines again: a run that refused, or a backup of
  # an install the previous release made, must never write .engines/first/.env itself (#378, C13).
  if [ "$resume" = yes ]; then compose up -d --wait --wait-timeout 300 || status=1; if [ -f "$(engine_folder first)/.env" ]; then engines_up || status=1; fi; addons_resume || status=1; fi
  # A run that stopped the worker for a gateway change and failed before the app started leaves it running again.
  if [ "$worker_stopped" = yes ]; then compose start worker || status=1; fi
  # Nothing this run stopped stays so, save what the restore that follows wants stopped (save-since).
  [ -n "$leave_stopped" ] || start_stopped || status=1
  # It joins the network of every Engine that started, now that it runs (a restore or a failed update may have left it
  # stopped during the Engines' start, #1056).
  join_started_engine_networks || status=1
  # An update that failed before its Engines all started: the previous release keeps serving, so its own Engine files
  # go back on disk in place of the ones the update copied, whichever step failed. After a rollback this copies the kept
  # ones again, in case the rollback stopped before it did.
  # A rollback removes the files this release brought itself once no Engine of it can restart on them.
  if [ "$status" -ne 0 ] && [ -n "$engine_files" ]; then
    if [ "$engine_files" = rollback ]; then
      previous_engine_files_kept_back || echo "The previous release's own Engine files could not be put back: run the install command again." >&2
    elif previous_engine_files_back; then
      echo "This update stopped before its Engines started: the previous release's own Engine files are back." >&2
    else
      echo "The previous release's own Engine files could not be put back: run the install command again." >&2
    fi
  fi
  rm -f .env.install.tmp
  # An update or an install run replaces the release a kept snapshot is (#3358): a run that finished replaced it, and one
  # that stopped put it back, so its scratch folder goes with the rest.
  keep=keep
  case "${operation:-install}" in update|install) keep=no;; esac
  clear_lock_folder "$keep" || status=1
  # The images an update replaced go only once every step left it whole, this handler's own included (#2110): an exit
  # that fails here can still send the update back, and that must remove nothing.
  if [ "$status" -eq 0 ] && { [ "${operation:-}" = update ] || [ "${operation:-}" = install ]; }; then record_install_images || true; fi
  if [ "$status" -eq 0 ] && [ "${operation:-}" = update ]; then prune_old_images || true; prune_pulled_images || true; fi
  if [ "$status" -eq 0 ]; then case "${operation:-}" in update|install) prune_pinned_images || true;; esac; fi
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
# The helper images it runs, pinned by their index digest as the install's own service images are (#3186): they read and
# write the install's secrets, so no registry that answers for a tag decides what runs.
node_image=node:22.14.0-alpine3.21@sha256:9bef0ef1e268f60627da9ba7d7605e8831d5b56ad07487d24d1aa386336d1944
alpine_image=alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab
# What reads and writes the backup store (#5818, ADR 0116), run only on an install that names one.
restic_image=ghcr.io/restic/restic:0.19.1@sha256:2f0373803493361f9304a57150d464677f69a9dad487afec202105aafb2592f2
# The app and the worker join every Company's Engine network through a Compose file the installer writes beside the
# release's (#773, ADR 0018: the installer on the host writes it; no Docker API enters the install):
# docker-compose.engines.yml, made again from the Engines this install has before every Compose command that makes
# containers, so any such command that recreates them (an update, a restore, an Owner's own `docker compose ... -f
# docker-compose.engines.yml up --force-recreate`, README) leaves them on each Engine's network, the app as `web` there.
# A network that is gone (a Company removed) is left out, so the file never names one Compose cannot find.
engines_file=docker-compose.engines.yml
write_engines_file() {
  ef_networks=
  for ef_name in $(engine_names); do
    ef_network=$(engine_network_of "$ef_name")
    [ "$ef_name" = first ] && ef_network=${ef_network:-gtmworks-engine-first}
    [ -n "$ef_network" ] || continue
    docker network inspect "$ef_network" > /dev/null 2>&1 || continue
    case " $ef_networks " in *" $ef_network "*) ;; *) ef_networks="$ef_networks $ef_network" ;; esac
  done
  {
    echo '# Written by scripts/install.sh before every Compose command (#773): the app and the worker on each Company'"'"'s'
    echo '# Engine network. Do not edit: the next install command writes it again from the Engines this install has.'
    if [ -z "$ef_networks" ]; then echo 'services: {}'; else
      echo 'services:'
      for ef_service in web worker; do
        echo "  $ef_service:"
        echo '    networks:'
        echo '      default: {}'
        for ef_net in $ef_networks; do
          if [ "$ef_service" = web ]; then echo "      $ef_net:"; echo '        aliases: [web]'; else echo "      $ef_net: {}"; fi
        done
      done
      echo 'networks:'
      for ef_net in $ef_networks; do echo "  $ef_net:"; echo '    external: true'; done
    fi
  } > "$engines_file.tmp" && mv "$engines_file.tmp" "$engines_file"
}
# Only a command that makes containers (up, create) needs the file: it is written then, from the Engines there are now.
compose() {
  case "$1" in
    up|create) write_engines_file || return 1
      docker compose --env-file .env.install -f docker-compose.install.yml -f "$engines_file" "$@" ;;
    *) docker compose --env-file .env.install -f docker-compose.install.yml "$@" ;;
  esac
}
# An install made by a release before #956 ran a mailbox service (mail, Mailpit). Compose leaves a container running
# when its service leaves the file, so an update removes that container itself, with the port it published.
remove_old_mailbox() {
  old_mailbox=$(docker ps -aq --filter 'label=com.docker.compose.project=gtmworks-install' --filter 'label=com.docker.compose.service=mail')
  [ -z "$old_mailbox" ] || docker rm -f $old_mailbox > /dev/null
}
# The image every Company's work sandbox runs (#392, ADR 0059): a release names it by tag and digest and the install
# pulls it; a source checkout builds it from its one build file. Its reference is written under .install-lock while the
# run is in flight and only moved to .work-sandbox-image when the run succeeds (#393), so a run that failed records no
# image it did not finish with. Every sandbox of an install reads that one file.
work_sandbox_tag=gtmworks-work-sandbox:local
# A reference pinned by digest that Docker already holds is exactly the image the release names, so it is not asked of
# the registry again: an automatic update downloaded it before its last quiet check (scripts/get.sh automatic_images), and
# a registry that is slow or does not answer neither widens the gap before the Engines' recreation nor fails the run
# (#3195). A reference without a digest is pulled as before.
# Whether Docker holds the image for the platform it runs (#3212): a digest pulled once with --platform for another one
# resolves to that foreign image, which this host cannot run, so a held image counts only when its platform is the
# server's. Either platform it cannot read counts as not held, and the image is pulled as before.
held_for_host() {
  held_platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$1" 2> /dev/null) && [ -n "$held_platform" ] || return 1
  host_platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}' 2> /dev/null) && [ -n "$host_platform" ] || return 1
  [ "$held_platform" = "$host_platform" ]
}
pull_unless_held() {
  case "$1" in *@sha256:*) if held_for_host "$1"; then return 0; fi;; esac
  docker pull "$1"
}
work_sandbox_image() {
  if [ -n "$sandbox_image" ]; then
    echo "Pulling the work sandbox image: $sandbox_image"
    pull_unless_held "$sandbox_image" || return 1
    printf '%s\n' "$sandbox_image" > .install-lock/work-sandbox-image
  else
    # Tests only (#401): CI's install areas load the run's one sandbox image under this tag, as they load the app image.
    if [ "${GTMWORKS_IMAGE_PREBUILT:-}" = true ] && docker image inspect "$work_sandbox_tag" > /dev/null 2>&1; then
      echo "Using the prebuilt work sandbox image (GTMWORKS_IMAGE_PREBUILT=true): $work_sandbox_tag"
    else
      echo "Building the work sandbox image: $work_sandbox_tag"
      # The image the sandboxes run now keeps a name of its own while the build replaces the tag, so an update whose
      # sandboxes do not start puts it back (restore_previous_engine, ADR 0023).
      if docker image inspect "$work_sandbox_tag" > /dev/null 2>&1; then
        docker tag "$work_sandbox_tag" "$work_sandbox_tag-previous" || return 1
        # Only this run's rebuild moves the tag, so only this run puts it back: a -previous an earlier run left is older.
        : > .install-lock/work-sandbox-rebuilt
      else
        # No image yet: no earlier one stands in for it on a rollback.
        docker image rm "$work_sandbox_tag-previous" > /dev/null 2>&1 || true
      fi
      docker build --tag "$work_sandbox_tag" sandbox || return 1
    fi
    printf '%s\n' "$work_sandbox_tag" > .install-lock/work-sandbox-image
  fi
}
# The image a sandbox may start from now: the one this run made, or the one an earlier successful run recorded. It never
# builds or pulls anything: the exit handler starts Engines after a run that failed, and must not start a build there.
work_sandbox_ref() { cat .install-lock/work-sandbox-image 2> /dev/null || cat .work-sandbox-image 2> /dev/null; }
# The images an update replaced (#2110): once the install is whole, the app and work sandbox repositories keep the images
# this release runs and the release before it, so a go-back needs no pull, and every other image of those two
# repositories that no container uses goes. A container still using one keeps it: an Agent's sandbox may run a sandbox
# image an update went past. No other repository on the host is looked at, so the database, Hermes, an Add-on and
# anything a customer runs are never touched. A failed update stops before this, and a restore's final update runs the
# release it just put back, whose previous image is its own, so it removes nothing.
prune_old_images() {
  [ -n "$release_image" ] && [ -n "$previous_release_image" ] || return 0
  [ "$previous_release_image" != "$release_image" ] || return 0
  # The two repositories, without a tag: a main build names one tag every time, and a release's tag moves on.
  prune_app=${release_image%%@*}
  case "${prune_app##*/}" in *:*) prune_app=${prune_app%:*};; esac
  prune_sandbox=${sandbox_image%%@*}
  case "${prune_sandbox##*/}" in *:*) prune_sandbox=${prune_sandbox%:*};; esac
  # The image this release runs is kept by its digest, since its tag moved on; without it nothing is removed.
  prune_digest=${release_image%%@*}
  case "${prune_digest##*/}" in *:*) prune_digest=${prune_digest%:*};; esac
  prune_app_id=$(docker image inspect --format '{{.Id}}' "$prune_digest@${release_image##*@}" 2> /dev/null || true)
  [ -n "$prune_app_id" ] || { echo 'The images the update replaced were not removed: Docker does not hold the image this release runs.' >&2; return 0; }
  prune_keep=" $prune_app_id "
  # The images kept beside it: the sandbox this release runs, and the app and sandbox the release before it ran.
  for prune_ref in "$(cat .work-sandbox-image 2> /dev/null || true)" "$previous_release_image" "$previous_sandbox_image"; do
    [ -n "$prune_ref" ] || continue
    case "$prune_ref" in *@sha256:*)
      prune_base=${prune_ref%%@*}
      case "${prune_base##*/}" in *:*) prune_base=${prune_base%:*};; esac
      prune_ref="$prune_base@${prune_ref##*@}";;
    esac
    prune_id=$(docker image inspect --format '{{.Id}}' "$prune_ref" 2> /dev/null || true)
    [ -z "$prune_id" ] || prune_keep="$prune_keep$prune_id "
  done
  # Every image a container still uses, running and stopped alike.
  prune_used=' '
  for prune_container in $(docker ps -aq --no-trunc 2> /dev/null || true); do
    prune_id=$(docker inspect --format '{{.Image}}' "$prune_container" 2> /dev/null || true)
    [ -z "$prune_id" ] || prune_used="$prune_used$prune_id "
  done
  # An image belongs to a repository through its tag or through a digest it was pulled by, which stays after its tag
  # moved on. The repository is compared whole, so one whose path only ends with one of these two is not taken for it.
  prune_removed=0
  prune_freed=0
  for prune_id in $(docker image ls --all --quiet --no-trunc 2> /dev/null | sort -u); do
    case "$prune_keep$prune_used" in *" $prune_id "*) continue;; esac
    prune_refs=$(docker image inspect --format '{{range .RepoTags}}{{println .}}{{end}}{{range .RepoDigests}}{{println .}}{{end}}' "$prune_id" 2> /dev/null) || continue
    prune_ours=no
    prune_other=no
    prune_ours_refs=
    while IFS= read -r prune_ref; do
      [ -n "$prune_ref" ] || continue
      prune_repository=${prune_ref%%@*}
      case "${prune_repository##*/}" in *:*) prune_repository=${prune_repository%:*};; esac
      if [ "$prune_repository" = "$prune_app" ] || { [ -n "$prune_sandbox" ] && [ "$prune_repository" = "$prune_sandbox" ]; }
      then prune_ours=yes; prune_ours_refs="$prune_ours_refs $prune_ref"
      else prune_other=yes
      fi
    done <<EOF
$prune_refs
EOF
    [ "$prune_ours" = yes ] || continue
    # An image only these two repositories name goes whole, by the ID that passed the checks above, so a tag another
    # Docker client moves meanwhile cannot take a different image's reference. One another repository also names stays
    # for it, and only its references in these two repositories go; a reference that moved to another image is left.
    if [ "$prune_other" = no ]; then
      prune_size=$(docker image inspect --format '{{.Size}}' "$prune_id" 2> /dev/null || echo 0)
      docker image rm "$prune_id" > /dev/null 2>&1 || true
      if ! docker image inspect "$prune_id" > /dev/null 2>&1; then
        prune_removed=$((prune_removed + 1))
        prune_freed=$((prune_freed + ${prune_size:-0}))
      fi
    else
      for prune_ref in $prune_ours_refs; do
        [ "$(docker image inspect --format '{{.Id}}' "$prune_ref" 2> /dev/null || true)" = "$prune_id" ] || continue
        docker image rm "$prune_ref" > /dev/null 2>&1 || true
      done
    fi
  done
  if [ "$prune_removed" = 1 ]; then prune_noun=image; else prune_noun=images; fi
  echo "Removed $prune_removed old gtmworks $prune_noun, freeing about $((prune_freed / 1048576)) MiB."
}
# The image ID a reference names, read as the clean-ups read it: a reference by digest is read without its tag.
image_id_of() {
  case "$1" in
    '') return 1;;
    *@sha256:*) io_base=${1%%@*}; case "${io_base##*/}" in *:*) io_base=${io_base%:*};; esac
      docker image inspect --format '{{.Id}}' "$io_base@${1##*@}" 2> /dev/null;;
    *) docker image inspect --format '{{.Id}}' "$1" 2> /dev/null;;
  esac
}
# The exact IDs of the app image this install runs and of the one it ran before (#3064), written once an install or an
# update finished whole and read while every reference still names them: Docker may later drop both the tag and the digest
# an image was pulled by, and the clean-up of the downloads below must still know these two. An install that runs the
# image it ran already keeps the release before it as it was.
record_install_images() {
  [ -n "$release_image" ] || return 0
  # Docker cannot say which image runs: no record is better than one naming another build, and the clean-up refuses
  # until a run records it again.
  ri_installed=$(image_id_of "$release_image") || { rm -f .install-images; return 0; }
  ri_was=$(sed -n 's/^installed //p' .install-images 2> /dev/null || true)
  ri_previous=$(sed -n 's/^previous //p' .install-images 2> /dev/null || true)
  # The release this update replaced, as it read it before it began, names the release before; the record's own image
  # does only when that cannot be read (a run that failed late since may have moved what served without recording it).
  ri_from=
  if [ -n "$previous_release_image" ] && [ "$previous_release_image" != "$release_image" ]; then
    ri_from=$(image_id_of "$previous_release_image" || true)
  fi
  if [ -n "$ri_from" ] && [ "$ri_from" != "$ri_installed" ]; then ri_previous=$ri_from
  elif [ -n "$ri_was" ] && [ "$ri_was" != "$ri_installed" ]; then ri_previous=$ri_was
  fi
  # The release line is this run's proof that it finished whole: the clean-up the updater runs between updates trusts no
  # .install-release that a run wrote before failing later.
  { echo "release $release_image"; echo "installed $ri_installed"; [ -z "$ri_previous" ] || echo "previous $ri_previous"; } \
    > .install-images.tmp && mv .install-images.tmp .install-images
}
# The images a release pins beside its own two: the Engine, the database and the services around it, the Plan board Add-on
# and the installer's helpers, by the digest each is pinned by. A newer release that pins another left the one before on
# the disk for good, and an Engine image alone is over 4 GB. .install-pins holds what this release pins and
# .install-pins-before what the last one that pinned otherwise did: those two stay, so a go-back needs no pull, and an
# image only an earlier one pinned goes. An image a container uses stays, and so does one a tag names, as gtmworks pulls
# these by digest and a tag is the owner's own pull (Docker may remove both names with one). One that stays is asked about
# again the next time. A Company whose Agents wait for the release (#4492) keeps the Engine image its own template names.
pinned_images() {
  { sed -n 's/^ *image: *\([^$ ][^ ]*@sha256:[a-f0-9]*\) *$/\1/p' docker-compose.install.yml "$engine_template" "$agents_releases"/*/scripts/engine-template*.yml 2> /dev/null
    printf '%s\n' "$node_image" "$alpine_image"; ! grep -q '^GTMWORKS_BACKUP_STORE=' .env.install 2> /dev/null || printf '%s\n' "$restic_image"; } | while IFS= read -r pi_ref; do
    [ "$pi_ref" != "$release_image" ] || continue
    pi_base=${pi_ref%%@*}
    case "${pi_base##*/}" in *:*) pi_base=${pi_base%:*};; esac
    printf '%s@%s\n' "$pi_base" "${pi_ref##*@}"
  done | sort -u
}
prune_pinned_images() {
  [ -n "$release_image" ] || return 0
  pinned_images > .install-pins.tmp && [ -s .install-pins.tmp ] || return 1
  if [ -s .install-pins ] && ! cmp -s .install-pins.tmp .install-pins; then
    { [ ! -s .install-pins-before ] || grep -Fvx -f .install-pins -f .install-pins.tmp .install-pins-before || true; } > .install-pins-gone
    cp .install-pins .install-pins-before.tmp || return 1
    while IFS= read -r pi_gone; do
      pi_tags=$(docker image inspect --format '{{len .RepoTags}}' "$pi_gone" 2> /dev/null) || continue
      if [ "$pi_tags" = 0 ] && docker image rm "$pi_gone" > /dev/null 2>&1; then echo "Removed an image no release this install keeps runs: $pi_gone"
      else printf '%s\n' "$pi_gone" >> .install-pins-before.tmp; fi
    done < .install-pins-gone
    rm -f .install-pins-gone
    mv .install-pins-before.tmp .install-pins-before || return 1
  fi
  mv .install-pins.tmp .install-pins
}
# The app images this install downloaded through a tag that moves (#3064): gtmworks.sh writes into .gtmworks-pulled the
# exact ID each pull of main or stable brought, read right after the pull and only when Docker held no image of that ID
# before it. Once the tag moves on, Docker can drop both the tag and the digest of such an image (the containerd image
# store does), so the repository clean-up above, which goes by those names, never finds it again; this one goes by those
# IDs alone, and never takes an image as this install's for its name, label or command. It keeps the image the install
# runs and the one it ran before (.install-images), the one an update in progress or either moving tag names now, the
# work sandbox image, and every image a container uses, running or stopped; an image another repository also names is
# shared, and stays. An ID Docker no longer holds leaves the list; nothing is forced and nothing is pruned by filter. When
# Docker cannot say what it holds or what a container uses, the install has not recorded what it runs, or the install is
# not whole (an update failed or was stopped, so neither .install-release nor the record of a run that finished whole names
# this release), nothing goes. The list's own lock (.gtmworks-pulled.lock) is held while it is read and written again,
# and the list is replaced whole, so a pull gtmworks.sh records meanwhile waits and is never lost, nor is the list cut
# short by a run that stops half way.
prune_pulled_images() {
  [ -n "$release_image" ] && [ -f .gtmworks-pulled ] || return 0
  { [ "$(cat .install-release 2> /dev/null || true)" = "$release_image" ] \
    && [ "$(sed -n 's/^release //p' .install-images 2> /dev/null || true)" = "$release_image" ]; } \
    || { echo 'The downloads a newer one replaced were not removed: this install does not run this release whole yet.' >&2; return 1; }
  # Only the folder whose containers make up the install Docker runs may remove its downloads: a folder another install
  # took over keeps a record that is no longer the install's, whoever runs it.
  pp_owners=$(docker ps -a --filter label=com.docker.compose.project=gtmworks-install \
    --format '{{.Label "com.docker.compose.project.working_dir"}}') \
    || { echo 'The downloads a newer one replaced were not removed: Docker did not list its containers.' >&2; return 1; }
  pp_here=$(pwd -L) pp_physical=$(pwd -P)
  # A folder a line: its path may hold spaces.
  pp_other=$(printf '%s\n' "$pp_owners" | grep -Fvx -e "$pp_here" -e "$pp_physical" -e '' | head -n 1 || true)
  [ -z "$pp_other" ] || { echo "The downloads a newer one replaced were not removed: the install Docker runs is in $pp_other." >&2; return 1; }
  ( flock -w 30 8 || exit 0; prune_pulled_held ) 8>> .gtmworks-pulled.lock
}
prune_pulled_held() {
  pp_listed=$(grep -E '^sha256:[a-f0-9]{64}$' .gtmworks-pulled | sort -u || true)
  if [ -z "$pp_listed" ]; then rm -f .gtmworks-pulled-new; return 0; fi
  pp_held=$(docker image ls --all --quiet --no-trunc) \
    || { echo 'The downloads a newer one replaced were not removed: Docker did not list its images.' >&2; return 1; }
  pp_installed=$(sed -n 's/^installed //p' .install-images 2> /dev/null || true)
  [ -n "$pp_installed" ] \
    || { echo 'The downloads a newer one replaced were not removed: this install has not recorded the image it runs yet.' >&2; return 1; }
  pp_app=${release_image%%@*}
  case "${pp_app##*/}" in *:*) pp_app=${pp_app%:*};; esac
  pp_keep=" $pp_installed $(sed -n 's/^previous //p' .install-images 2> /dev/null || true) "
  pp_pending=$(sed -n '1p' .gtmworks-pending 2> /dev/null || true)
  case "$pp_pending" in main@sha256:*) pp_pending=$pp_app@${pp_pending#main@};; v*) pp_pending=$pp_app:$pp_pending;; *) pp_pending=;; esac
  for pp_ref in "$(cat .install-release 2> /dev/null || true)" "$previous_release_image" "$pp_pending" "$pp_app:main" "$pp_app:stable" \
    "$(cat .work-sandbox-image 2> /dev/null || true)"; do
    pp_id=$(image_id_of "$pp_ref" || true)
    [ -z "$pp_id" ] || pp_keep="$pp_keep$pp_id "
  done
  # What a container uses is kept only while it does: those downloads are looked at again on the updater's next run.
  pp_used=' '
  pp_containers=$(docker ps -aq --no-trunc) \
    || { echo 'The downloads a newer one replaced were not removed: Docker did not list its containers.' >&2; return 1; }
  for pp_container in $pp_containers; do
    pp_id=$(docker inspect --format '{{.Image}}' "$pp_container" 2> /dev/null) || {
      # A container removed since the list holds no image; one Docker cannot read may hold any of them.
      ! docker inspect "$pp_container" > /dev/null 2>&1 || {
        echo 'The downloads a newer one replaced were not removed: Docker did not say which image a container uses.' >&2; return 1; }
      continue; }
    pp_used="$pp_used$pp_id "
  done
  pp_left=
  pp_again=no
  pp_removed=0
  pp_freed=0
  for pp_id in $pp_listed; do
    printf '%s\n' "$pp_held" | grep -qxF "$pp_id" || continue
    case "$pp_used" in *" $pp_id "*) case "$pp_keep" in *" $pp_id "*) ;; *) pp_again=yes;; esac;; esac
    # A download whose references Docker could not read stays, and is looked at again.
    if pulled_image_removable "$pp_id"; then
      pp_size=$(docker image inspect --format '{{.Size}}' "$pp_id" 2> /dev/null || echo 0)
      docker image rm "$pp_id" > /dev/null 2>&1 || true
      # Gone only when Docker lists its images without it: a Docker that stopped answering removed nothing it can show.
      if pp_now=$(docker image ls --all --quiet --no-trunc 2> /dev/null) && ! printf '%s\n' "$pp_now" | grep -qxF "$pp_id"; then
        pp_removed=$((pp_removed + 1))
        pp_freed=$((pp_freed + ${pp_size:-0}))
        continue
      fi
      pp_again=yes
    elif [ $? -eq 2 ]; then pp_again=yes
    fi
    pp_left="$pp_left$pp_id
"
  done
  printf '%s' "$pp_left" > .gtmworks-pulled.tmp && mv .gtmworks-pulled.tmp .gtmworks-pulled
  # A download still held by a container, or one Docker did not remove, is asked about again on the next run.
  [ "$pp_again" = yes ] || rm -f .gtmworks-pulled-new
  [ "$pp_removed" -gt 0 ] || return 0
  if [ "$pp_removed" = 1 ]; then pp_noun=download; else pp_noun=downloads; fi
  echo "Removed $pp_removed gtmworks $pp_noun a newer one replaced, freeing about $((pp_freed / 1048576)) MiB."
}
# Whether a downloaded image may go (prune_pulled_held's $pp_keep, $pp_used and $pp_app): none of the kept ones, named by no other
# repository, and by no tag of the app's but the moving ones: an image someone tagged again is theirs to keep. 2 when
# Docker could not say what names it.
pulled_image_removable() {
  case "$pp_keep$pp_used" in *" $1 "*) return 1;; esac
  pr_refs=$(docker image inspect --format '{{range .RepoTags}}{{println .}}{{end}}{{range .RepoDigests}}{{println .}}{{end}}' "$1" 2> /dev/null) || return 2
  for pr_ref in $pr_refs; do
    case "$pr_ref" in "$pp_app@sha256:"*|"$pp_app:main"|"$pp_app:stable") ;; *) return 1;; esac
  done
  return 0
}
# A Company's Engine (ADR 0018) is made from the template shipped with the release, as its own Compose project: the pinned
# official Hermes image, its own data volume, its own key and its own network. The app and the worker join that network;
# the Engine joins nothing else. The installer makes the first Company's Engine; `gtmworks company add` (#382, #383) makes
# a later Company's the same way, one folder under .engines/<slug>, and holds an unnamed Owner's Company behind a
# first-Owner link. An install made before ADR 0018 keeps its existing
# `hermes` volume, now under the first Engine's name, so its Agents' memory, Skills and history stay.
engine_template=scripts/engine-template.yml
engine_address=http://gtmworks-engine-first:8642
engine_management=http://gtmworks-engine-first:9119
engine_volume=gtmworks-install_hermes
engine_project() { printf 'gtmworks-engine-%s' "$1"; }
# The name an Engine's container calls itself, the same each time it is made (#5850): the project's, cut to the 63
# characters Linux takes, as a Company's folder can be longer. Two Engines may share a cut one: each has a board of its own.
engine_hostname() { engine_project "$1" | cut -c1-63 | sed 's/-*$//'; }
# engines_as_next names a folder of the Engines' files as an update would write them (agents_unchanged), empty for their own.
engine_folder() { printf '%s/%s' "${engines_as_next:-.engines}" "$1"; }
# The work sandbox each Engine works through (#393, ADR 0018): its container, the Company's work folder volume, its own
# network and the small volume its host key is kept in. Every name comes from the Engine's folder, as its Engine's names
# do, so a restore needs no other record; none begins with `gtmworks-engine`, so the Engine counts stay what they were.
sandbox_container() { printf 'gtmworks-sandbox-%s' "$1"; }
# The sandbox's exit (#394): its container and the one network of the Company's that routes out.
exit_container() { printf 'gtmworks-exit-%s' "$1"; }
exit_network() { printf 'gtmworks-exit-%s' "$1"; }
# The one-off step that copies the sandbox image's Screen driver into the Engine's volume (#711): its container stays
# after it exits, so it has a name of its own, taken away with the sandbox and the exit.
screen_driver_container() { printf 'gtmworks-screen-driver-%s' "$1"; }
# The Company's work folder and its sandbox's home live on its work disk (#507, ADR 0032): one filesystem of a fixed size,
# an image file under .work-disks/<Engine folder>/ mounted at fs/ there, which these two volumes bind (fs/work, fs/home).
# Before #507 the work folder was a plain volume on the server's own disk (gtmworks-work-<folder>, now old_work_volume):
# the first run of this release moves it onto the disk, and the volume goes once the run has finished.
work_volume() { printf 'gtmworks-folder-%s' "$1"; }
home_volume() { printf 'gtmworks-home-%s' "$1"; }
old_work_volume() { printf 'gtmworks-work-%s' "$1"; }
work_disk_folder() { printf '%s/.work-disks/%s' "$PWD" "$1"; }
work_network() { printf 'gtmworks-work-%s' "$1"; }
host_key_volume() { printf 'gtmworks-sandbox-hostkey-%s' "$1"; }
# What one sandbox gets by default (the RAM and CPU the install gives a Company's sandbox, the size of its work disk, and
# the process limit and shared memory Chromium needs) is set in one place, the sandbox service of
# scripts/engine-template.yml, from the install job's measurement (#400); nothing here repeats a default. A Company's own
# memory, CPU and disk limit (#396, #507), given to `company add` or `company limits`, is kept in its Engine's folder
# beside its key, as SANDBOX_MEMORY, SANDBOX_CPUS and SANDBOX_DISK, and only that file gives them to Compose and the disk:
# a value left in the shell never reaches a sandbox, so an update, a restore and a recreate give every sandbox the limits
# its Company was given, and a Company given none the template's default.
sandbox_limit() { sed -n "s/^SANDBOX_$2=//p" "$(engine_folder "$1")/.env" 2> /dev/null; }
# A limit is refused before anything changes when it is not one Docker reads as a size or a number of CPUs; what Docker
# itself refuses (more CPUs than the server has) fails the sandbox's start, which takes the change back.
check_limits() {
  [ -z "$1" ] || printf '%s\n' "$1" | grep -Eqx '[1-9][0-9]*[mg]' \
    || { echo "The memory limit is a whole number of megabytes or gigabytes, such as 512m or 2g, not $1." >&2; return 1; }
  [ -z "$2" ] || { printf '%s\n' "$2" | grep -Eqx '[0-9]+(\.[0-9]{1,2})?' && awk -v cpus="$2" 'BEGIN { exit !(cpus > 0) }'; } \
    || { echo "The CPU limit is a number of CPUs above 0, such as 1 or 1.5, not $2." >&2; return 1; }
  # A work disk holds the sandbox's home beside the work folder, so it is at least a gigabyte.
  [ -z "${3:-}" ] || { printf '%s\n' "$3" | grep -Eqx '[1-9][0-9]*[mg]' && [ "$(megabytes "$3")" -ge 1024 ]; } \
    || { echo "The disk limit is a whole number of megabytes or gigabytes of at least 1g, such as 5g or 20g, not $3." >&2; return 1; }
}
# One Company's limits (memory, CPUs, disk) written into its Engine's file, owner-only, under a temporary name then moved
# into place; an empty value leaves that limit to the template's default. A memory limit of its own is noted with the
# default it was written under (SANDBOX_MEMORY_DEFAULT), so an update raises it only once for each new default (#711).
write_limits() {
  file="$(engine_folder "$1")/.env"
  {
    grep -Ev '^SANDBOX_(MEMORY|CPUS|MEMORY_DEFAULT|DISK)=' "$file" || true
    [ -z "$2" ] || printf 'SANDBOX_MEMORY=%s\nSANDBOX_MEMORY_DEFAULT=%s\n' "$2" "$(default_sandbox_memory)"
    [ -z "$3" ] || printf 'SANDBOX_CPUS=%s\n' "$3"
    [ -z "${4:-}" ] || printf 'SANDBOX_DISK=%s\n' "$4"
  } > "$file.tmp" || return 1
  chmod 600 "$file.tmp" || return 1
  mv "$file.tmp" "$file" || return 1
}
# The install's default memory for one sandbox, read from the one place it is set, the sandbox service of the template.
default_sandbox_memory() { sed -n 's/^    mem_limit: ${SANDBOX_MEMORY:-\([0-9]*[mg]\)}$/\1/p' "$engine_template"; }
# The install's default work disk for one Company, read from the same place (#507).
default_sandbox_disk() { sed -n 's/^      gtmworks.disk: ${SANDBOX_DISK:-\([0-9]*[mg]\)}$/\1/p' "$engine_template"; }
# A size as Docker reads it (512m, 2g) in megabytes.
megabytes() { case "$1" in *g) echo $(( ${1%g} * 1024 ));; *m) echo "${1%m}";; *) return 1;; esac; }
# A Company's sandbox holds its Screen, which its Agents share (#711), so an update to a release whose default memory is larger raises a
# Company's own limit below it to that default, once for that default, and never lowers one; a limit the Owner sets after
# that (`company limits`) is noted under the same default and kept. A Company with no limit of its own follows the default,
# and its file is not touched.
raise_sandbox_memory() {
  own=$(sandbox_limit "$1" MEMORY)
  [ -n "$own" ] || return 0
  default=$(default_sandbox_memory)
  test -n "$default" || { echo "The sandbox's default memory is not in $engine_template." >&2; return 1; }
  [ "$(sandbox_limit "$1" MEMORY_DEFAULT)" != "$default" ] || return 0
  [ "$(megabytes "$own")" -lt "$(megabytes "$default")" ] || return 0
  write_limits "$1" "$default" "$(sandbox_limit "$1" CPUS)" "$(sandbox_limit "$1" DISK)" || return 1
  echo "The work sandbox of the Engine $1 had $own of memory: raised to $default, the new default, so its Screen fits."
}
# The template on disk says which layout its Engines run: this release's, whose work folder is on the Company's work disk
# (#507), or a previous release's, whose work folder is the plain volume it always had. A rollback starts the previous
# release's Engines from that release's own template, so they get the folder that release knows.
disk_layout() { grep -q 'SANDBOX_HOME_VOLUME' "$engine_template"; }
layout_work_volume() { if disk_layout; then work_volume "$1"; else old_work_volume "$1"; fi; }
# The one-off helper for a Company's work disk (#507, ADR 0032): the work sandbox image's own fixed command (work-disk), as
# root, privileged for its loop device and its mount, with the host's process table to mount in the Docker daemon's mount
# namespace, no network, and only this Company's folder under .work-disks. It never stays running and takes nothing from
# the Company but its size. The previous release's work folder (a plain volume) is lent to it read-only while there is
# one, so a disk it makes moves that folder in.
work_disk() {
  disk_image=$(work_sandbox_ref)
  test -n "$disk_image" || { echo "The work sandbox image is not recorded: run sh scripts/install.sh." >&2; return 1; }
  disk_folder=$(work_disk_folder "$1")
  mkdir -p "$disk_folder/fs" && chmod 700 "${disk_folder%/*}" || return 1
  disk_old=
  if [ "$2" = mount ] && docker volume inspect "$(old_work_volume "$1")" > /dev/null 2>&1; then
    disk_old="--mount=type=volume,src=$(old_work_volume "$1"),dst=/old,readonly"
  fi
  docker run --rm --privileged --pid host --network none --user 0 --entrypoint /usr/local/bin/work-disk \
    -v "$disk_folder:/disk" ${disk_old:+"$disk_old"} "$disk_image" "$2" "$disk_folder" ${3:+"$3"}
}
# A Company's work disk made, resized or mounted at its limit (SANDBOX_DISK, or the template's default), and the two
# volumes that bind it. A size changes only with nothing using the disk: the Company's Engine and sandbox stop first, and
# the caller starts them again. A previous work folder too large for the limit, moved onto a new disk, gets a disk that
# holds it, and that size becomes the Company's limit. 4, with disk_used set to the MiB it holds, when a smaller limit
# does not hold what is on it: the disk stays as it was and mounted.
work_disk_up() {
  disk_slug=$1
  disk_size=$(sandbox_limit "$disk_slug" DISK)
  [ -n "$disk_size" ] || disk_size=$(default_sandbox_disk)
  test -n "$disk_size" || { echo "The work disk's default size is not in $engine_template." >&2; return 1; }
  disk_status=0
  disk_out=$(work_disk "$disk_slug" mount "$disk_size") || disk_status=$?
  if [ "$disk_status" -eq 3 ]; then
    docker stop "$(engine_project "$disk_slug")" "$(sandbox_container "$disk_slug")" > /dev/null 2>&1 || true
    work_disk "$disk_slug" unmount || { echo "The work disk of the Engine $disk_slug is in use and could not be resized." >&2; return 1; }
    disk_status=0
    disk_out=$(work_disk "$disk_slug" mount "$disk_size") || disk_status=$?
  fi
  # A disk this run made is named in the scratch folder, so an update that goes back takes it away again.
  if printf '%s\n' "$disk_out" | grep -qx made; then printf '%s\n' "$disk_slug" >> .install-lock/work-disks-made; fi
  disk_used=$(printf '%s\n' "$disk_out" | sed -n 's/^used //p')
  case "$disk_status" in
    0|4) ;;
    *) echo "The work disk of the Engine $disk_slug could not be made or mounted." >&2; return 1;;
  esac
  disk_moved=$(printf '%s\n' "$disk_out" | sed -n 's/^size //p')
  if [ -n "$disk_moved" ]; then
    write_disk_limit "$disk_slug" "$disk_moved" || return 1
    echo "The work folder of the Engine $disk_slug needed more than $disk_size: its work disk is $disk_moved."
  fi
  bind_volume "$(work_volume "$disk_slug")" "$(work_disk_folder "$disk_slug")/fs/work" || return 1
  bind_volume "$(home_volume "$disk_slug")" "$(work_disk_folder "$disk_slug")/fs/home" || return 1
  # A refused smaller size leaves the disk mounted as it was, bound like any other.
  return "$disk_status"
}
# A Company's disk limit alone, kept with its other limits in its Engine's file. Not through write_limits, which notes a
# memory limit with the default of this release and so would skip the raise an update owes it (raise_sandbox_memory).
write_disk_limit() {
  disk_file="$(engine_folder "$1")/.env"
  { grep -v '^SANDBOX_DISK=' "$disk_file" || true; printf 'SANDBOX_DISK=%s\n' "$2"; } > "$disk_file.tmp" || return 1
  chmod 600 "$disk_file.tmp" && mv "$disk_file.tmp" "$disk_file"
}
# A volume that binds one folder of a work disk. It holds nothing of its own: one that binds another path (an install
# folder moved) is made again. While the disk is not mounted its folder does not exist, so a container using the volume
# does not start rather than write to the server's own disk.
bind_volume() {
  bound=$(docker volume inspect -f '{{index .Options "device"}}' "$1" 2> /dev/null) || bound=
  [ "$bound" != "$2" ] || return 0
  if [ -n "$bound" ]; then docker volume rm "$1" > /dev/null || return 1; fi
  docker volume create --driver local --opt type=none --opt o=bind --opt device="$2" "$1" > /dev/null
}
# A Company's work disk unmounted and deleted, with its volumes, once nothing uses it. Its folder goes only when empty, so
# nothing on a disk still mounted is ever removed with it.
remove_work_disk() {
  docker volume rm "$(work_volume "$1")" "$(home_volume "$1")" > /dev/null 2>&1 || true
  [ -d "$(work_disk_folder "$1")" ] || return 0
  work_disk "$1" remove || return 1
  rmdir "$(work_disk_folder "$1")/fs" "$(work_disk_folder "$1")"
}
# What this run made of the work disks, taken away when an update goes back (#507): the previous release's Engines run
# the work folder they had, so a disk this update made, with its copy of that folder, goes, and the next update moves the
# folder again. What an Agent wrote on that disk between the move and the failure goes with it: the previous release
# serves from the folder as it was when the update began. This release's Engine and sandbox of that Company hold the
# disk, so they go first; the previous release's own start makes them again.
remove_new_work_disks() {
  [ -f .install-lock/work-disks-made ] || return 0
  for disk_name in $(sort -u .install-lock/work-disks-made); do
    docker rm -f "$(engine_project "$disk_name")" "$(sandbox_container "$disk_name")" > /dev/null 2>&1 || true
    remove_work_disk "$disk_name" \
      || echo "The work disk this update made for the Engine $disk_name could not be removed: run the update again." >&2
  done
  rm -f .install-lock/work-disks-made
}
# The previous release's work folders go once this run, which moved each onto its Company's work disk, is whole (#507).
drop_moved_work_volumes() {
  for disk_name in $(engine_names); do
    moved=$(old_work_volume "$disk_name")
    [ -f "$(work_disk_folder "$disk_name")/fs.img" ] || continue
    docker volume inspect "$moved" > /dev/null 2>&1 || continue
    docker volume rm "$moved" > /dev/null \
      || echo "The previous work folder $moved is on its work disk now but could not be removed: docker volume rm $moved" >&2
  done
}
# A Company's Engine started again after its work disk was resized, and healthy before this returns.
start_engine_again() {
  [ "$(docker inspect -f '{{.State.Running}}' "$(engine_project "$1")" 2> /dev/null)" != true ] || return 0
  docker start "$(engine_project "$1")" > /dev/null || return 1
  healthy_within "$(engine_project "$1")" "${GTMWORKS_ENGINE_WAIT:-300}"
}
# The Engine reaches its sandbox as every Agent's command does (#396): over ssh, as the Engine's own user, with its own
# key and the host key its known_hosts pins. A few tries, as Docker's name for the sandbox can take a moment to answer.
sandbox_reachable() {
  for attempt in 1 2 3; do
    docker exec -u hermes "$(engine_project "$1")" ssh -i /opt/data/ssh/id_ed25519 -o BatchMode=yes -o StrictHostKeyChecking=yes \
      -o UserKnownHostsFile=/opt/data/.ssh/known_hosts -o LogLevel=ERROR -o ConnectTimeout=10 -p 2222 pn@sandbox true > /dev/null 2>&1 \
      && return 0
    sleep 2
  done
  return 1
}
# The private key an Engine dials its sandbox with, and the sandbox's own host key, both made in the one sandbox image
# (it has ssh-keygen; the Engine has none) and written into the Engine's data volume and the host-key volume. The Engine's
# known_hosts is written to the host key's public half at the address its ssh client uses, so a recreated sandbox keeps
# the host key its Engine trusts. The deviation from a pinned known_hosts: Hermes's ssh client is hard-coded
# StrictHostKeyChecking=accept-new (tools/environments/ssh.py), so gtmworks cannot demand a known host; it pre-seeds the
# Engine's file instead, and accept-new still refuses a host whose key changed. The public key is printed for the Compose
# environment and never written to a file of the install.
sandbox_keys() {
  slug=$1
  folder=$(engine_folder "$slug")
  volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$folder/.env")
  test -n "$volume" || { echo "The Engine $slug names no data volume: run sh scripts/install.sh." >&2; return 1; }
  # An Engine the exit handler starts after a run that failed before the image was recorded (a failed update, a backup)
  # starts only from an image an earlier run recorded: this never builds or pulls one from the exit handler (#393).
  image=$(engine_sandbox_ref "$slug")
  test -n "$image" || { echo "The work sandbox image is not recorded: run sh scripts/install.sh." >&2; return 1; }
  docker volume create "$volume" > /dev/null || return 1
  docker volume create "$(host_key_volume "$slug")" > /dev/null || return 1
  # The work folder is on the Company's work disk (#507), made or mounted here before anything writes to it; a previous
  # release's template, started again by a rollback, keeps its plain volume.
  if disk_layout; then
    work_disk_up "$slug" || [ $? -eq 4 ] || return 1
  else
    docker volume create "$(old_work_volume "$slug")" > /dev/null || return 1
  fi
  keys_failed=0
  keys=$(docker run --rm --user 0 --entrypoint sh -v "$volume:/data" -v "$(host_key_volume "$slug"):/keys" \
    -v "$(layout_work_volume "$slug"):/work" "$image" -ec '
      set -e
      # An Engine with no sandbox key yet is one made before the work sandbox (#397): the files each of its Agents made in
      # the old Library root of its profile (`workspace`, on the disk of the Engine) are copied once into the own folder
      # of that Agent in the work folder of the Company, before the key is made, so a run that fails here copies again. A
      # file already there is never replaced, a link is copied as a link and never followed, every copy is readable by
      # the Library of the Engine, the originals stay as they are, and nothing goes into the folder of another Agent.
      if [ ! -s /data/ssh/id_ed25519 ]; then
        for old in /data/profiles/*/workspace; do
          [ -d "$old" ] && [ ! -L "$old" ] || continue
          profile=${old#/data/profiles/}; profile=${profile%/workspace}
          [ ! -L "/data/profiles/$profile" ] || continue
          install -d -m 755 -o 1000 -g 1000 "/work/$profile"
          tar -C "$old" --owner=1000 --group=1000 --numeric-owner --mode=u+rwX,go+rX -cf - . | tar -C "/work/$profile" --skip-old-files -xf -
        done
      fi
      install -d -m 700 -o 10000 -g 10000 /data/ssh
      if [ ! -s /data/ssh/id_ed25519 ]; then
        ssh-keygen -q -t ed25519 -N "" -C "gtmworks-work-sandbox" -f /data/ssh/id_ed25519
        echo made
      else
        ssh-keygen -y -f /data/ssh/id_ed25519 > /data/ssh/id_ed25519.pub
      fi
      chown 10000:10000 /data/ssh/id_ed25519 /data/ssh/id_ed25519.pub
      chmod 600 /data/ssh/id_ed25519
      chmod 644 /data/ssh/id_ed25519.pub
      if [ ! -s /keys/ssh_host_ed25519_key ]; then
        ssh-keygen -q -t ed25519 -N "" -C "gtmworks-work-sandbox-host" -f /keys/ssh_host_ed25519_key
      else
        ssh-keygen -y -f /keys/ssh_host_ed25519_key > /keys/ssh_host_ed25519_key.pub
      fi
      chown 1000:1000 /keys/ssh_host_ed25519_key /keys/ssh_host_ed25519_key.pub
      chmod 600 /keys/ssh_host_ed25519_key
      chmod 644 /keys/ssh_host_ed25519_key.pub
      install -d -m 700 -o 10000 -g 10000 /data/.ssh
      { grep -v "^\[sandbox\]:2222 " /data/.ssh/known_hosts 2> /dev/null || true; printf "[sandbox]:2222 %s\n" "$(cat /keys/ssh_host_ed25519_key.pub)"; } > /data/.ssh/known_hosts
      chown 10000:10000 /data/.ssh/known_hosts
      chmod 600 /data/.ssh/known_hosts
      printf "client %s\n" "$(cat /data/ssh/id_ed25519.pub)"
      printf "host %s\n" "$(cat /keys/ssh_host_ed25519_key.pub)"
    ') || keys_failed=1
  # An Engine whose key this run made is named in the scratch folder, so an update that goes back takes that key out
  # again (remove_new_sandbox_parts, #479); also when a later step of the same run failed, since the key stays made.
  if printf '%s\n' "$keys" | grep -qx made; then printf '%s\n' "$slug" >> .install-lock/sandbox-keys-made; fi
  [ "$keys_failed" = 0 ] || return 1
  sandbox_key=$(printf '%s\n' "$keys" | sed -n 's/^client //p')
  sandbox_host_key=$(printf '%s\n' "$keys" | sed -n 's/^host //p')
  test -n "$sandbox_key" && test -n "$sandbox_host_key" \
    || { echo "The work sandbox keys of the Engine $slug could not be made." >&2; return 1; }
}
# Every Engine the install has, one folder each under .engines: the first Engine and every Company's own. A backup, a
# restore and a stop cover each of them (#386); a folder with no .env is not an Engine.
engine_names() {
  for folder in .engines/*/; do
    [ -f "$folder/.env" ] || continue
    name=${folder#.engines/}
    printf '%s\n' "${name%/}"
  done
}
# The sandbox's names and image reach Compose in its environment only, never in .env.install or the Engine's own
# file: the names are derived from the folder above, so a restore needs no second record, and the public key that
# belongs to this Engine's private key is passed here. A template read from another folder than its own (agents_unchanged)
# keeps the paths it names.
engine() {
  slug=$1
  shift
  # A template asked about before it is in place (agents_unchanged) is read where it is, as from the folder it would be in.
  engine_file=$engine_template engine_as=
  if [ -n "${engines_as_next:-}" ]; then engine_as=$PWD/$agents_folder/scripts; else engine_file=$(engine_template_of "$slug"); fi
  SANDBOX_IMAGE=${SANDBOX_IMAGE:-$(engine_sandbox_ref "$slug" || printf '%s' "$work_sandbox_tag")} \
  ENGINE_HOSTNAME=$(engine_hostname "$slug") \
  SANDBOX_NAME=$(sandbox_container "$slug") \
  SANDBOX_AUTHORIZED_KEY=${sandbox_key:-} \
  SANDBOX_MEMORY=$(sandbox_limit "$slug" MEMORY) \
  SANDBOX_CPUS=$(sandbox_limit "$slug" CPUS) \
  SANDBOX_DISK=$(sandbox_limit "$slug" DISK) \
  SANDBOX_HOST_KEY_VOLUME=$(host_key_volume "$slug") \
  SANDBOX_HOME_VOLUME=$(home_volume "$slug") \
  WORK_VOLUME=$(layout_work_volume "$slug") \
  WORK_NETWORK=$(work_network "$slug") \
  EXIT_NAME=$(exit_container "$slug") \
  SCREEN_DRIVER_NAME=$(screen_driver_container "$slug") \
  EXIT_NETWORK=$(exit_network "$slug") \
  docker compose --project-name "$(engine_project "$slug")" ${engine_as:+--project-directory} ${engine_as:+"$engine_as"} --env-file "$(engine_folder "$slug")/.env" -f "$engine_file" "$@" 2>&"${engine_errors_fd:-2}"
}
# An Engine's key lives in its own file, never in .env.install, the file the app and the worker read their environment
# from (#385, ADR 0018). A fresh install makes the first Engine's; an install the previous release made keeps the key it
# has, moved here unchanged, so the Engine that already holds the Company's Agents, memory, Skills, history and sign-in
# keeps answering.
engine_key() {
  file="$(engine_folder "${1:-first}")/.env"
  test -f "$file" || return 0
  sed -n 's/^ENGINE_KEY=//p' "$file"
}
adopt_engine_key() {
  key=$(engine_key first)
  if [ -z "$key" ]; then key=$(sed -n 's/^HERMES_API_KEY=//p' .env.install); fi
  if [ -z "$key" ]; then
    key=$(docker run --rm -v "$PWD/lib:/code:ro" "$node_image" node /code/install-env.mjs engine-key) || return 1
  fi
  test -n "$key" || { echo 'Could not make an Engine key: run sh scripts/install.sh.' >&2; return 1; }
  # The Engine's own file is written and in place before the install's file loses its HERMES_API_KEY line (#378, C7): a
  # write that fails leaves the install exactly as it was, with its key still where it was.
  write_engine_env first "$key" "$engine_volume" "$(engine_project first)" || return 1
  drop_install_env_key || return 1
}
# No Engine key sits in .env.install. An install made before ADR 0018 kept it there; its line goes as the key moves into
# the Engine's own file, and nothing else in the file changes.
drop_install_env_key() {
  grep -q '^HERMES_API_KEY=' .env.install || return 0
  sed '/^HERMES_API_KEY=/d' .env.install > .install-lock/env.tmp || return 1
  chmod 600 .install-lock/env.tmp || return 1
  mv .install-lock/env.tmp .env.install || return 1
}
# gtmworks's plugin as every Engine loads it (#3206): the release's source (lib/engine/gtmworks-plugin) written into one
# package folder, its plugin.yaml stating the revision of the plugin's other files, which the source never states, so
# two changes to two plugin files never write one shared line. lib/engine/plugin-package.mjs is the one contract that
# computes it: the installer's node image prints the package's plugin.yaml from the source, mounted read-only, so the host
# needs no Node and no container writes the install's disk (a rootless Docker's user mapping could refuse it). The
# installer copies the plugin's other files itself, __pycache__ left out as the contract leaves it out. The folder sits
# in .engines/, beside the Engines that mount it read-only (scripts/engine-template.yml): no Engine's own folder (its
# name starts with a dot, so engine_names never lists it) and nothing git keeps, so a source install's checkout stays
# clean. It is built whole in a staging folder beside it first, so a failed copy leaves the mounted one as it was, and a
# run whose package is the same (a Company added, a repeat install) leaves the mounted one untouched (#3353). Only a
# changed package is written over it, in place, never replaced, as a running Engine bind-mounts it; an update keeps the
# previous one first (keep_previous_engine). Every file is readable by the Engine's user under the installer's umask
# 077. A release with no plugin (before #1056) writes none.
plugin_package=.engines/.gtmworks-plugin
package_plugin() {
  [ -f lib/engine/gtmworks-plugin/plugin.yaml ] || return 0
  staged=.engines/.gtmworks-plugin-staged
  rm -rf "$staged" || return 1
  mkdir -p "$staged" || return 1
  { docker run --rm -v "$PWD/lib:/code:ro" "$node_image" node /code/engine/plugin-package-write.mjs manifest /code/engine/gtmworks-plugin \
      > "$staged.yaml" &&
    cp -R lib/engine/gtmworks-plugin/. "$staged/" &&
    find "$staged" -name __pycache__ -prune -exec rm -rf {} + &&
    mv "$staged.yaml" "$staged/plugin.yaml" &&
    chmod -R a+rX "$staged"; } || { rm -rf "$staged" "$staged.yaml"; return 1; }
  if [ -d "$plugin_package" ] && diff -r "$staged" "$plugin_package" > /dev/null 2>&1; then
    rm -rf "$staged"
    # The same bytes, but a run stopped between its copy and its chmod may have left them unreadable to the Engine's
    # user (diff compares no modes): the modes are repaired in place, the files themselves kept.
    chmod -R a+rX "$plugin_package" || return 1
    return 0
  fi
  # A Company added never replaces the package the running Engines mount (#3353): only an install or an update writes a
  # changed one, and an update keeps the previous one first for its rollback. A package on disk that is not this source's
  # stops the Company here, before its Engine's file is written, and the running Engines keep theirs whole. So does a
  # missing or incomplete one (an update stopped mid-copy): its repair is the install's, which writes every Engine's file.
  if [ "${operation:-}" = company ]; then
    rm -rf "$staged"
    echo "The plugin the running Engines load is not this release's: run the install command first, then add the Company." >&2
    return 1
  fi
  mkdir -p "$plugin_package" || return 1
  find "$plugin_package" -mindepth 1 -exec rm -rf {} + || return 1
  cp -R "$staged/." "$plugin_package/" || return 1
  chmod -R a+rX "$plugin_package" || return 1
  rm -rf "$staged"
}
# The plugin's revision, as the package's plugin.yaml states it: a release whose plugin changed gets a new one, and every
# Engine's file names it so Compose recreates the Engine and Hermes loads the new code (#1056).
plugin_release_revision() {
  sed -n 's/.*Revision \([0-9a-f]\{12\}\)\..*/\1/p' "$plugin_package/plugin.yaml" 2> /dev/null | head -n 1
}
# The plugin revision one Engine's own file names (#1056).
engine_plugin_revision() {
  sed -n 's/^ENGINE_PLUGIN_REVISION=//p' "$(engine_folder "$1")/.env" 2> /dev/null
}
# One value for the files of scripts/ the Engine's template mounts: the managed settings and the start hooks (#4499). An
# Engine reads them when it starts, and Compose does not see that a mounted file's content changed, so every Engine's file
# names this beside the plugin's revision. The template itself is not in it: Compose hashes what it says. A template that
# mounts none has no value.
engine_files_revision() {
  mounted=$(sed -n 's#^ *- \./\(engine-[^:]*\):.*#scripts/\1#p' "$engine_template" 2> /dev/null)
  [ -n "$mounted" ] || return 0
  # shellcheck disable=SC2086 # One word per file: the names are the template's own and hold no space.
  cksum $mounted | cksum | tr ' ' -
}
# The files' revision one Engine's own file names (#4499).
engine_named_files_revision() {
  sed -n 's/^ENGINE_FILES_REVISION=//p' "$(engine_folder "$1")/.env" 2> /dev/null
}
# What one Company's Agents run from (#4492): the files the Engine's template mounts, the template and the plugin's package,
# in a folder of their own that is never written again. An Engine reads these files whenever it starts, by itself too, so
# while one Company waits for its Agents to finish, a newer release's files must not take the place of the ones it runs
# from. The folder is named by what is in it, so a release that changes none of them gives an Engine the same folder and
# leaves it running. It has the install's own layout, so the template's mounts are right in it as they are written. An
# Engine's own file names its template there, and the image of its work sandbox: the four lines of engine_release_lines are
# all that moves one Company from a release to another, written at once. The lines of the release the install runs are in
# .engines/.release, once it runs whole: an Engine whose file has others waits for it (scripts/get.sh agents_waiting).
agents_releases=.engines/.releases
agents_release_file=.engines/.release
template_name() { printf 'engine-template-%s.yml' "$(cksum < "$1" | tr ' ' -)"; }
# The folder of a release with this plugin revision and this revision of the mounted files.
agents_folder_of() { printf '%s/%s-%s' "$agents_releases" "${1:-none}" "${2:-none}"; }
# The four lines: <plugin revision> <files' revision> <template, by its path in the folder> <work sandbox image>.
engine_release_lines() {
  printf 'ENGINE_PLUGIN_REVISION=%s\nENGINE_FILES_REVISION=%s\nENGINE_TEMPLATE=%s\nENGINE_SANDBOX_IMAGE=%s\n' "$1" "$2" "$3" "$4"
}
engine_release_names='ENGINE_PLUGIN_REVISION|ENGINE_FILES_REVISION|ENGINE_TEMPLATE|ENGINE_SANDBOX_IMAGE'
# This release's folder made from the files on disk, whole or not at all, and its lines in .install-lock/agents-release.
agents_release() {
  package_plugin || return 1
  ar_plugin=$(plugin_release_revision) ar_files=$(engine_files_revision)
  agents_folder=$(agents_folder_of "$ar_plugin" "$ar_files")
  if [ ! -d "$agents_folder" ]; then
    rm -rf "$agents_releases/.staged" || return 1
    mkdir -p "$agents_releases/.staged/scripts" "$agents_releases/.staged/.engines" || return 1
    for ar_file in scripts/engine-*; do
      case "$ar_file" in scripts/engine-template.yml) continue;; esac
      [ ! -f "$ar_file" ] || cp -p "$ar_file" "$agents_releases/.staged/scripts/" || return 1
    done
    [ ! -d "$plugin_package" ] || cp -R "$plugin_package" "$agents_releases/.staged/.engines/" || return 1
    # The Engine's user reads them, whatever the installer's umask.
    chmod -R a+rX "$agents_releases/.staged" || return 1
    mv "$agents_releases/.staged" "$agents_folder" || return 1
  fi
  ar_template=$agents_folder/scripts/$(template_name "$engine_template")
  if [ ! -f "$ar_template" ]; then
    cp "$engine_template" "$ar_template.tmp" && mv "$ar_template.tmp" "$ar_template" || return 1
  fi
  engine_release_lines "$ar_plugin" "$ar_files" "$ar_template" "$(work_sandbox_ref || true)" > .install-lock/agents-release
}
engine_line() { sed -n "s/^$2=//p" "$1/.env" 2> /dev/null; }
# The template an Engine starts from: its own, or the install's for an Engine no run of this installer started yet.
engine_template_of() {
  et_own=$(engine_line "$(engine_folder "$1")" ENGINE_TEMPLATE)
  if [ -n "$et_own" ] && [ -f "$et_own" ]; then printf '%s' "$et_own"; else printf '%s' "$engine_template"; fi
}
engine_sandbox_ref() {
  es_own=$(engine_line "$(engine_folder "$1")" ENGINE_SANDBOX_IMAGE)
  if [ -n "$es_own" ] && [ -f "$(engine_line "$(engine_folder "$1")" ENGINE_TEMPLATE)" ]; then printf '%s\n' "$es_own"; else work_sandbox_ref; fi
}
# The release's lines from the file $2 in place of an Engine's own, every other line kept, in one rename.
set_engine_release() {
  sr_file=$(engine_folder "$1")/.env
  { grep -Ev "^($engine_release_names)=" "$sr_file" || true; cat "$2"; } > "$sr_file.tmp" || return 1
  chmod 600 "$sr_file.tmp" && mv "$sr_file.tmp" "$sr_file"
}
# The folders no Engine runs from any more go, once a run left the install whole.
drop_old_agents_releases() {
  for old_folder in "$agents_releases"/*/; do
    [ -d "$old_folder" ] || continue
    # A folder that cannot go is said and tried again by the next run: it fails no install that is whole.
    grep -qsF "ENGINE_TEMPLATE=$old_folder" .engines/*/.env .engines/*/.env.before "$agents_release_file" || rm -rf "$old_folder" \
      || echo "The files of an earlier release in $old_folder could not be removed: nothing runs from them, and the next update tries again." >&2
  done
}
# One line of an Engine's own file replaced, or added: <Engine> <name> <value>.
set_engine_line() {
  file=$(engine_folder "$1")/.env
  { grep -v "^$2=" "$file" || true; printf '%s=%s\n' "$2" "$3"; } > "$file.tmp" || return 1
  chmod 600 "$file.tmp" && mv "$file.tmp" "$file"
}
# A main Agent's own copy of gtmworks's plugin, from a release before #1056, is moved out of its profile before the Engine
# starts: a profile's plugin folder takes precedence over the install's mounted one, and an Engine that loads the old copy
# keeps it registered after the files go (spec #1054, #1056). It is kept in the profile's home, not under plugins/ which
# the Engine scans, until the update succeeds; a rollback to the previous release puts it back. The volume is the Engine's
# own; the installer's node image runs it, so no host path is needed.
stash_old_profile_plugin() {
  volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$(engine_folder "$1")/.env" 2> /dev/null)
  [ -n "$volume" ] || return 0
  docker run --rm --user 0 -v "$volume:/data" --entrypoint sh "$node_image" -ec '
    for profile in /data/profiles/co-*; do
      [ -d "$profile" ] || continue
      rm -rf "$profile/.gtmworks-plugin"
      if [ -d "$profile/plugins/gtmworks" ]; then
        mv "$profile/plugins/gtmworks" "$profile/.gtmworks-plugin"
      fi
    done
  ' || return 1
}
# The per-profile copies a successful update took out are dropped once this release's Engines run; their new Engines use
# the installed mount (#1056).
drop_stashed_profile_plugins() {
  for name in $(engine_names); do
    volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$(engine_folder "$name")/.env" 2> /dev/null)
    [ -n "$volume" ] || continue
    docker run --rm --user 0 -v "$volume:/data" --entrypoint sh "$node_image" -ec '
      for stashed in /data/profiles/co-*/.gtmworks-plugin; do
        [ -e "$stashed" ] || continue
        rm -rf "$stashed"
      done
    ' || return 1
  done
}
# A failed update that goes back to a release before #1056 puts each main Agent's copy back where its Engine loads it.
restore_stashed_profile_plugins() {
  for name in $(engine_names); do
    volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$(engine_folder "$name")/.env" 2> /dev/null)
    [ -n "$volume" ] || continue
    docker run --rm --user 0 -v "$volume:/data" --entrypoint sh "$node_image" -ec '
      for stashed in /data/profiles/co-*/.gtmworks-plugin; do
        [ -e "$stashed" ] || continue
        profile=${stashed%/.gtmworks-plugin}
        mkdir -p "$profile/plugins"
        rm -rf "$profile/plugins/gtmworks"
        mv "$stashed" "$profile/plugins/gtmworks"
      done
    ' || return 1
  done
}
# An update that pins another Engine release keeps each Engine's data as it was (#4864): a new Hermes changes the data's own
# format at its first start, so the release before could start again on its image and its files and still not read its
# Conversations. The Engine is stopped, its volume copied whole beside it, and only then does the new release start on it.
# `.engines/<name>/.data-before` names the image the copy belongs to and is written last, so a copy cut off is no copy. One a
# killed update left goes back only under the release it belongs to, and gives way to a new one once an update leaves the
# image the Engine runs by then. No Company's volume can have the copy's name: an Engine's slug holds no `_`.
engine_data_before() { printf '%s_before' "$1"; }
# The Engine image a template pins.
template_image() { sed -n 's/^    image: //p' "$1" | head -n 1; }
keep_engine_data() {
  [ "${operation:-}" = update ] || return 0
  kd_container=$(engine_project "$1") kd_marker=$(engine_folder "$1")/.data-before
  # The image that wrote the data last: the container's, or, for an Engine someone took down, the one its template pinned.
  kd_id=$(docker ps -aq --no-trunc --filter "name=^$kd_container\$") || { echo "Docker could not say whether $kd_container is there, so its data could not be kept before the update." >&2; return 1; }
  if [ -n "$kd_id" ]; then kd_image=$(docker inspect -f '{{.Config.Image}}' "$kd_container") || return 1
  else kd_image=$(template_image "$(engine_template_before "$1")" 2> /dev/null) || kd_image=; fi
  [ -n "$kd_image" ] && [ "$kd_image" != "$(template_image "$(engine_template_of "$1")")" ] || return 0
  kd_volume=$(engine_line "$(engine_folder "$1")" ENGINE_VOLUME)
  [ -n "$kd_volume" ] || { echo "The Engine $kd_container names no data volume, so its data could not be kept before the update." >&2; return 1; }
  drop_engine_data_before "$1" || return 1
  docker volume inspect "$kd_volume" > /dev/null 2>&1 || return 0
  if [ -n "$kd_id" ]; then
    # Noted, so a run that ends before the new Engine takes its place starts it again as it was.
    note_stopped "$kd_id" || return 1
    stopped_for_data "$kd_container" || return 1
  fi
  echo "Keeping the data of $kd_container as it is before the new Engine..."
  if ! docker run --rm --user 0 -v "$kd_volume:/data:ro" -v "$(engine_data_before "$kd_volume"):/before" --entrypoint sh "$node_image" -ec '
      need=$(du -sm /data | cut -f 1) free=$(df -Pm /before | awk "NR == 2 { print \$4 }")
      case "$need$free" in *[!0-9]*) ;; *) if [ "$free" -le $((need + 512)) ]; then
        echo "Not enough free space in the folder Docker keeps its data in to keep the data of the Agents before this update: it takes about $need MB, and $free MB are free there, of which 512 MB stay for gtmworks itself. Free space, then run the update again." >&2
        exit 1
      fi;; esac
      cp -a /data/. /before/ && sync'; then
    docker volume rm -f "$(engine_data_before "$kd_volume")" > /dev/null 2>&1 || true
    echo "The data of $kd_container could not be kept, so its new Engine was not started." >&2
    return 1
  fi
  printf '%s\n' "$kd_image" > "$kd_marker.tmp" && mv "$kd_marker.tmp" "$kd_marker"
}
# One Engine stopped, seen stopped: Docker can give up on a stop seconds before the container exits (#1804).
stopped_for_data() {
  docker stop "$1" > /dev/null 2>&1 || true
  sd_left=${GTMWORKS_STOP_WAIT:-60}
  until [ "$(docker inspect -f '{{.State.Running}}' "$1" 2> /dev/null)" = false ]; do
    [ "$sd_left" -gt 0 ] || { echo "The Engine $1 did not stop, so its data was left as it is." >&2; return 1; }
    sleep 1
    sd_left=$((sd_left-1))
  done
}
# The data goes back before the release it belongs to starts again. An Engine still on that release's image never gave its
# data to another, so its own data, the newest, stays. The new release's data goes only once the copy is known to be there,
# and the copy stays until the Engine runs on what it put back.
engine_data_back() {
  db_marker=$(engine_folder "$1")/.data-before db_half=$(engine_folder "$1")/.data-half db_container=$(engine_project "$1")
  [ -s "$db_marker" ] || return 0
  # A copy goes back under its own release alone, unless a put back was cut off: then nothing else is whole.
  [ -f "$db_half" ] || [ "$(cat "$db_marker")" = "$(template_image "$(engine_template_of "$1")")" ] || return 0
  if db_image=$(docker inspect -f '{{.Config.Image}}' "$db_container" 2> /dev/null); then
    [ -f "$db_half" ] || [ "$db_image" != "$(cat "$db_marker")" ] || return 0
    stopped_for_data "$db_container" || return 1
  fi
  db_volume=$(engine_line "$(engine_folder "$1")" ENGINE_VOLUME)
  db_before=$(engine_data_before "$db_volume")
  if [ -z "$db_volume" ] || ! docker volume inspect "$db_before" > /dev/null 2>&1; then
    echo "The data $db_container had before the update is not there to put back ($db_before)." >&2
    return 1
  fi
  # Until all of it is back no release starts on what is there (engine_start).
  : > "$db_half" || return 1
  docker run --rm --user 0 -v "$db_volume:/data" -v "$db_before:/before:ro" --entrypoint sh "$node_image" -ec '
    [ -n "$(ls -A /before)" ]
    find /data -mindepth 1 -maxdepth 1 -exec rm -rf {} +
    cp -a /before/. /data/ && sync
  ' || { echo "The data $db_container had before the update could not be put back: it is whole in the volume $db_before." >&2; return 1; }
  rm -f "$db_half"
}
# The copy is dropped once an Engine runs whole on its data, the new release's or the one it was put back for.
drop_engine_data_before() {
  dd_volume=$(engine_line "$(engine_folder "$1")" ENGINE_VOLUME)
  [ -n "$dd_volume" ] || return 0
  # The marker first: a volume left without one is no copy, and goes with the next.
  rm -f "$(engine_folder "$1")/.data-before" "$(engine_folder "$1")/.data-half" || return 1
  dd_before=$(engine_data_before "$dd_volume")
  ! docker volume inspect "$dd_before" > /dev/null 2>&1 || docker volume rm -f "$dd_before" > /dev/null \
    || { echo "The data kept before the update could not be removed: docker volume rm $dd_before" >&2; return 1; }
}
# One Engine's own file, written the moment it is complete (#378, C7): under a temporary name, owner-only, then moved into
# place, so a run ended in the middle of it leaves no half file and no Engine without the key it was given.
write_engine_env() {
  slug=$1 key=$2 volume=$3 network=$4
  folder=$(engine_folder "$slug")
  mkdir -p "$folder" || return 1
  # The Company's own sandbox limits (#396) stay when the file is written again, as each run writes the first Engine's,
  # with the default its memory limit was written under (#711), so an update does not raise the Owner's own limit again.
  kept=$(grep -E '^SANDBOX_(MEMORY|CPUS|MEMORY_DEFAULT|DISK)=' "$folder/.env" 2> /dev/null || true)
  # The release the file names is the one on disk, its folder made first (#3206, #4492).
  agents_release || return 1
  {
    printf 'ENGINE_NAME=%s\n' "$(engine_project "$slug")" &&
    printf 'ENGINE_KEY=%s\n' "$key" &&
    printf 'ENGINE_VOLUME=%s\n' "$volume" &&
    printf 'ENGINE_NETWORK=%s\n' "$network" &&
    cat .install-lock/agents-release &&
    { [ -z "$kept" ] || printf '%s\n' "$kept"; }
  } > "$folder/.env.tmp" || return 1
  chmod 600 "$folder/.env.tmp" || return 1
  mv "$folder/.env.tmp" "$folder/.env" || return 1
}
# This release's lines written into every Engine's file before its start: Compose recreates an Engine whose environment or
# mounts changed, so a release that changes only the plugin, a managed setting or a start hook still reaches it (#1056,
# #4499). A fresh install has no Engine file yet; write_engine_env writes the same lines when it makes one.
write_plugin_revisions() {
  agents_release || return 1
  for name in $(engine_names); do
    set_engine_release "$name" .install-lock/agents-release || return 1
  done
}
# A container from the one-Hermes install (before ADR 0018) is not part of this compose file any more. An install whose
# one Engine still runs there is refused before anything changes (previous_release_engine, #1296), so the one this run can
# meet is the stopped container an earlier release's update moved its Engine out of and could not remove. It goes before
# the first Company's Engine starts on its volume. Only a stopped one is listed, so a running Engine is never removed; a
# removal Docker refuses fails nothing, and the next run removes it then.
remove_old_engine() {
  old=$(docker ps -aq --filter 'label=com.docker.compose.project=gtmworks-install' \
    --filter 'label=com.docker.compose.service=hermes' --filter status=exited --filter status=created) || return 1
  [ -n "$old" ] || return 0
  docker rm -f $old > /dev/null \
    || echo "The previous release's Engine container is stopped but could not be removed; the next install run removes it." >&2
}
# The app and the worker reach every Engine by its container name. Compose recreates them on an update, which drops the
# extra networks, so each connection is made again after every start of the stack. The app answers on each Engine's
# network as `web`, the name its own scripts use there (`http://web:8080/v1`), so a probe or a model server on that
# network reaches it without a second address; the worker needs no name there. An install made before this name keeps
# its connection and joins again with it.
join_engine_network() {
  network=$1
  test -n "$network" || return 0
  # The installer's Compose file names every Engine network there is now (#773), this one included, so a recreate by any
  # Compose command that reads it keeps the app and the worker on it.
  write_engines_file || return 1
  for service in web worker; do
    # A stopped service is joined by the caller after it starts (the Engines' start stops the worker, #1056).
    ids=$(compose ps -q "$service") || return 1
    # Two apps while the version before is kept beside the new one (#4495): each is on the network.
    for id in $ids; do
    container_name=$(docker inspect -f '{{.Name}}' "$id") || return 1
    container_name=${container_name#/}
    alias=
    [ "$service" = web ] && alias=web
    if docker network inspect "$network" -f '{{range .Containers}}{{println .Name}}{{end}}' | grep -qx "$container_name"; then
      [ -z "$alias" ] && continue
      docker inspect -f "{{range \$network,\$settings := .NetworkSettings.Networks}}{{if eq \$network \"$network\"}}{{range .Aliases}}{{println .}}{{end}}{{end}}{{end}}" "$id" \
        | grep -qx "$alias" && continue
      docker network disconnect "$network" "$id" || return 1
    fi
    # Docker joins no container between two of its starts, and one that stops as soon as it starts is there most of the time.
    # That is a fault of the app and not of the Engine being joined, and the release this run installs may be its repair:
    # the app's own start comes after, on the networks its Compose file names, and is what fails when it still cannot run.
    crash_looping "$id" && continue
    if [ -n "$alias" ]; then
      docker network connect --alias "$alias" "$network" "$id" || crash_looping "$id" 5 || return 1
    else
      docker network connect "$network" "$id" || crash_looping "$id" 5 || return 1
    fi
    done
  done
}
# Whether Docker waits to start this container again, now or within the seconds given.
crash_looping() {
  cl_left=${2:-0}
  until [ "$(docker inspect -f '{{.State.Restarting}}' "$1" 2> /dev/null)" = true ]; do
    [ "$cl_left" -gt 0 ] || return 1
    cl_left=$((cl_left-1)); sleep 1
  done
}
engine_network_of() { sed -n 's/^ENGINE_NETWORK=//p' "$(engine_folder "$1")/.env"; }
join_engine_networks() {
  for name in $(engine_names); do
    join_engine_network "$(engine_network_of "$name")" || return 1
  done
}
# The app and the worker join the network of each Engine this run started; one that did not start has nothing to reach
# (#1056).
join_started_engine_networks() {
  for name in $started_engines; do
    join_engine_network "$(engine_network_of "$name")" || return 1
  done
}
# Whether an update leaves one Company's Agents as they are (#4490): its Engine, its work sandbox and the sandbox's two
# helpers are what this release would make, by the service definitions Compose hashed into them (the plugin's revision,
# the images and the limits are in them), by the images' own bytes and by the rest of the template, and each is in the
# state a finished start leaves it in. Compose is asked for the hashes only: its `up` runs the screen's one-off helper
# again though nothing changed. Whatever cannot be read, and any run but an update, is a change: the start then goes as
# it always did. With `engine` as the second argument, the Engine alone is asked about. It leaves sandbox_key, which every
# start reads again, as the key the sandbox was made with.
template_lines() { sed -e '/^ *#/d' -e '/^ *$/d' "$1"; }
# The template an Engine last started from: the one its file named before this run changed it, or, for an Engine from
# before #4492, the install's own from before this release's files came.
engine_template_before() {
  if [ -f ".engines/$1/.env.before" ]; then tb_own=$(sed -n 's/^ENGINE_TEMPLATE=//p' ".engines/$1/.env.before")
  elif [ -z "${engines_as_next:-}" ] && [ -f .install-lock/previous-engine/template-revisions ]; then
    tb_own=$(sed -n "s/^$1=//p" .install-lock/previous-engine/template-revisions)
  else tb_own=$(engine_line ".engines/$1" ENGINE_TEMPLATE); fi
  printf '%s' "${tb_own:-${kept_template:-.install-lock/previous-engine/engine-template.yml}}"
}
engine_unchanged() {
  case "${operation:-}" in update|leaves-agents|agents|disks) ;; *) return 1;; esac
  # A network or a volume of the template is in no service's hash.
  eu_kept=$(engine_template_before "$1") eu_now=$engine_template
  [ -n "${engines_as_next:-}" ] || eu_now=$(engine_template_of "$1")
  [ -f "$eu_kept" ] && [ "$(template_lines "$eu_kept")" = "$(template_lines "$eu_now")" ] || return 1
  # The key the sandbox was made with is in its definition; that it is still its Engine's is asked last, over ssh.
  sandbox_key=$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' "$(sandbox_container "$1")" 2> /dev/null | sed -n 's/^SSH_AUTHORIZED_KEY=//p')
  [ -n "$sandbox_key" ] || return 1
  eu_hashes=$(engine "$1" config --hash '*' 2> /dev/null) && [ -n "$eu_hashes" ] || return 1
  while read -r eu_service eu_hash; do
    [ -z "${2:-}" ] || [ "$eu_service" = "$2" ] || continue
    eu_state='running 0 healthy'
    case "$eu_service" in
      engine) eu_container=$(engine_project "$1");;
      sandbox) eu_container=$(sandbox_container "$1");;
      exit) eu_container=$(exit_container "$1");;
      screen-driver) eu_container=$(screen_driver_container "$1") eu_state='exited 0 none';;
      *) return 1;;
    esac
    eu_image=$(docker inspect -f '{{.Config.Image}}' "$eu_container" 2> /dev/null) && eu_image=$(image_id_of "$eu_image") && [ -n "$eu_image" ] || return 1
    [ "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}} {{.Image}} {{.State.Status}} {{.State.ExitCode}} {{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$eu_container" 2> /dev/null)" \
      = "$eu_hash $eu_image $eu_state" ] || return 1
  done <<EOF
$eu_hashes
EOF
  [ -n "${2:-}" ] || sandbox_reachable "$1"
}
# Whether it replaces no Company's Engine, the first one included, whatever it does to their work sandboxes.
no_engine_changes() {
  engine_unchanged first engine || return 1
  for name in $(engine_names); do
    [ "$name" = first ] || engine_unchanged "$name" engine || return 1
  done
}
# Whether a release would leave every Company's Agents as they are, asked before anything of it is written (#4493): each
# Engine's file as the release would write it, with the lines in the file $2, goes into a scratch folder $1 of this run, and
# engine_unchanged reads that in its place. The template is the one $engine_template names. It names the first it would
# start again.
agents_unchanged() {
  [ -s "$2" ] || { echo "the release's plugin could not be read."; return 1; }
  [ -n "$(engine_names)" ] || { echo 'this install has no Engine of its own yet.'; return 1; }
  au_changed=
  for name in $(engine_names); do
    mkdir -p "$1/$name" && cp ".engines/$name/.env" "$1/$name/.env" || return 1
    engines_as_next=$1
    set_engine_release "$name" "$2" || return 1
    engine_unchanged "$name" || au_changed=${au_changed:-$name}
    engines_as_next=
  done
  [ -n "$au_changed" ] || return 0
  echo "it starts the Engine or the work sandbox of $(engine_project "$au_changed") again, or what runs there could not be read."
  return 1
}
# Whether every Company's Agents can go on as they run while the pages move to this release, and take it later, each when
# they have finished (#4492): the Engine image is the one that runs, the release names the plugin each Engine loaded as one
# its pages are proven with (release-source/plugin-revisions, #4491, in the file $1) or ships it itself (the revision $2,
# which a release built with no such list has too), and each Engine runs from a folder of its own, so nothing the release
# writes is under a running Engine.
agents_can_follow() {
  [ -n "$(engine_names)" ] || { echo 'this install has no Engine of its own yet.'; return 1; }
  cf_image=$(template_image "$engine_template")
  for name in $(engine_names); do
    cf_own=$(engine_line ".engines/$name" ENGINE_TEMPLATE)
    [ -n "$cf_own" ] && [ -f "$cf_own" ] || { echo "$(engine_project "$name") does not run from its own files yet."; return 1; }
    [ -n "$cf_image" ] && [ "$(template_image "$cf_own")" = "$cf_image" ] || { echo "it pins another Engine than $(engine_project "$name") runs."; return 82; }
    cf_loaded=$(engine_line ".engines/$name" ENGINE_PLUGIN_REVISION)
    [ -n "$cf_loaded" ] && { [ "$cf_loaded" = "$2" ] || grep -Fxq "$cf_loaded" "$1" 2> /dev/null; } \
      || { echo "its pages are not proven with the version $(engine_project "$name") runs."; return 84; }
  done
}
plugin_revision_in() { sed -n 's/.*Revision \([0-9a-f]\{12\}\)\..*/\1/p' | head -n 1; }
# `leaves-agents <install folder>` and `agents-follow <install folder>`: whether an update of that install to this release
# needs no more than a copy of the database before it (#4493, ADR 0057), as it leaves every Company's Agents as they are, or
# as they can take the release later, each Company by itself (#4492). get.sh runs them from the folder it downloaded the
# release's two files to, before anything is placed; they change nothing of the install. Each answers no, with the reason,
# when the release applies a cutover, changes a service around the app (the database, sign-in, the database's API, storage,
# the gateway) or fails its own question about the Agents, and whenever one of these cannot be read: unknown is never safe.
# Its exit status says which (scripts/get.sh pages_code): 81 a cutover, 82 another Engine, 83 a service around the app, 84 a
# plugin its pages are not proven with, 1 what could not be read. With GTMWORKS_PAGES_SWITCH the pages are to move while the
# version before serves beside them (#4495), so the Plan board's own migrations are asked about too (board_staged).
leaves_agents() {
  la_files=$PWD la_next=$PWD/.install-lock/next
  mkdir -p "$la_next" || return 1
  la_unread='what the release changes could not be read.'
  docker run --rm "$release_image" sh -c 'cd /app/install && tar -cf - scripts/engine-*' > "$la_next/engine.tar" && tar -xf "$la_next/engine.tar" -C "$la_next" \
    && docker run --rm "$release_image" ls /app/install/supabase/migrations > "$la_next/migrations" \
    && docker run --rm "$release_image" node /app/install/lib/engine/plugin-package-write.mjs manifest /app/install/lib/engine/gtmworks-plugin > "$la_next/plugin.yaml" \
    || { echo "$la_unread"; return 1; }
  cd "$1" || return 1
  compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c 'select name from gtmworks_install.schema_migrations;' < /dev/null > "$la_next/applied" \
    && [ -s "$la_next/applied" ] || { echo 'the migrations this install applied could not be read.'; return 1; }
  la_cutover=$(grep '_cutover\.sql$' "$la_next/migrations" | grep -Fvx -f "$la_next/applied" | head -n 1 || true)
  [ -z "$la_cutover" ] || { echo "it applies a cutover ($la_cutover)."; return 81; }
  # The settings the release would add are in the services' definitions too.
  grep -v '^GTMWORKS_BACKUP_STORE' .env.install > "$la_next/settings" || true
  docker run --rm --env-file "$la_next/settings" "$release_image" node /app/install/lib/install-env.mjs missing > "$la_next/missing" \
    && { cat .env.install; echo; cat "$la_next/missing"; } > "$la_next/.env.install" || { echo "$la_unread"; return 1; }
  # What those services read from the install's files (the gateway's configuration) is in no definition's hash.
  for la_file in $(sed -n 's/^ *- \.\/\([^:]*\.[a-z]*\):.*/\1/p' "$la_files/docker-compose.install.yml"); do
    docker run --rm "$release_image" cat "/app/install/$la_file" > "$la_next/mounted" || { echo "$la_unread"; return 1; }
    cmp -s "$la_next/mounted" "$la_file" || { echo "it changes a file a service around the app reads ($la_file)."; return 83; }
  done
  # The app, the worker and the Plan board are what such an update replaces; every other service runs as it would be made.
  la_around() { grep -Ev '^(web|worker|plan-board) ' | sort; }
  docker compose --project-directory "$PWD" --env-file "$la_next/.env.install" -f "$la_files/docker-compose.install.yml" config --hash '*' > "$la_next/hashes" 2> /dev/null \
    && docker ps -a --filter label=com.docker.compose.project=gtmworks-install \
      --format '{{.Label "com.docker.compose.service"}} {{.Label "com.docker.compose.config-hash"}} {{.State}}' > "$la_next/running" \
    || { echo "$la_unread"; return 1; }
  [ -s "$la_next/hashes" ] && [ "$(sed 's/$/ running/' "$la_next/hashes" | la_around)" = "$(la_around < "$la_next/running")" ] \
    || { echo 'it changes a service around the app, or one does not run as it was made.'; return 83; }
  if [ "$operation" = agents-follow ]; then
    engine_template=$la_next/scripts/engine-template.yml
    docker run --rm "$release_image" cat /app/release-source/plugin-revisions > "$la_next/plugin-revisions" 2> /dev/null || true
    agents_can_follow "$la_next/plugin-revisions" "$(plugin_revision_in < "$la_next/plugin.yaml")" || return $?
    [ -z "${GTMWORKS_PAGES_SWITCH:-}" ] || board_staged "$la_files/docker-compose.install.yml" "$la_next"
    return
  fi
  next_release_lines "$la_next" "$(plugin_revision_in < "$la_next/plugin.yaml")" "$sandbox_image" || { echo "$la_unread"; return 1; }
  engine_template=$la_next/scripts/engine-template.yml kept_template=scripts/engine-template.yml SANDBOX_IMAGE=$sandbox_image
  agents_unchanged "$la_next/engines" "$la_next/agents-release"
}
# Whether the Plan board of the version before runs on what the one the compose file $1 pins does to its tables (#4495): each of
# its migrations this install has not applied says so with a line that starts `-- staged` (addons/plan-board/README.md). One
# that does not is taken as a cutover: nothing else tells. An install without the Plan board has none to ask about.
board_staged() {
  bs_none=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c "select to_regclass('plan_board.migrations') is null;" < /dev/null) || bs_none=
  [ "$bs_none" != t ] || return 0
  bs_image=$(sed -n '/^  plan-board:$/,/^  [a-z]/s/^    image: //p' "$1" | head -n 1)
  [ "$bs_none" = f ] && [ -n "$bs_image" ] \
    && compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c 'select name from plan_board.migrations;' < /dev/null > "$2/board-applied" \
    && docker run --rm --entrypoint sh "$bs_image" -c 'cd /addon/migrations && ls | while read -r one; do grep -q "^-- staged" "$one" || echo "$one"; done' > "$2/board-unsaid" \
    || { echo "what the release changes in the Plan board's tables could not be read."; return 1; }
  bs_unsaid=$(grep -Fvx -f "$2/board-applied" "$2/board-unsaid" | head -n 1 || true)
  [ -z "$bs_unsaid" ] || { echo "it changes the Plan board's tables without saying that the version before runs on them ($bs_unsaid)."; return 81; }
}
# The lines the release whose scripts/ are in the folder $1 would write, into $1/agents-release, with nothing made: <folder>
# <plugin revision> <work sandbox image>. It sets agents_folder to the folder its Engines would run from.
next_release_lines() {
  rm -f "$1/agents-release"
  [ -n "$2" ] || return 0
  nl_files=$( cd "$1" && engine_template=scripts/engine-template.yml && engine_files_revision ) || return 1
  agents_folder=$(agents_folder_of "$2" "$nl_files")
  engine_release_lines "$2" "$nl_files" "$agents_folder/scripts/$(template_name "$1/scripts/engine-template.yml")" "$3" > "$1/agents-release"
}
# The same question asked again by the update itself, right before its first migration, when only the database was copied
# (GTMWORKS_DATABASE_COPY, scripts/get.sh): something of the Agents may have changed since the first asking. It stops with
# 76, a wait and no failure (scripts/get.sh waits_status), and the next try takes the full backup: a person's update makes
# that try at once (#5774).
agents_still_left() {
  [ -n "${GTMWORKS_DATABASE_COPY:-}" ] || return 0
  as_plugin=$(docker run --rm -v "$PWD/lib:/code:ro" "$node_image" node /code/engine/plugin-package-write.mjs manifest /code/engine/gtmworks-plugin | plugin_revision_in)
  if [ -n "${GTMWORKS_AGENTS_FOLLOW:-}" ]; then
    docker run --rm "$release_image" cat /app/release-source/plugin-revisions > .install-lock/named-revisions 2> /dev/null || true
    as_why=$(agents_can_follow .install-lock/named-revisions "$as_plugin") && return 0
  else
    mkdir -p .install-lock/next && cp -R scripts .install-lock/next/ || return 1
    next_release_lines "$PWD/.install-lock/next" "$as_plugin" "$(work_sandbox_ref)" || return 1
    as_why=$(agents_unchanged "$PWD/.install-lock/next-engines" "$PWD/.install-lock/next/agents-release") && return 0
  fi
  if [ -n "${GTMWORKS_AUTOMATIC_UPDATE:-}" ]; then echo "The automatic update waits: only the database was copied, and $as_why Nothing was migrated: the next try takes the full backup."
  else echo "The update starts again with the full backup: only the database was copied, and $as_why Nothing was migrated."; fi
  return 76
}
# What the update did to the Agents, in its own words (#4490): read from the containers before the Engines' start and
# after it, never from what the update meant to do. A work sandbox counts with its exit. A container that cannot be read
# once the Engines run leaves the update saying so, never that the Agents were left running.
agents_state() {
  for name in $(engine_names); do
    as_engine=$(docker inspect -f '{{.Id}} {{.State.StartedAt}}' "$(engine_project "$name")" 2> /dev/null) || as_engine=unread
    as_sandbox=$(docker inspect -f '{{.Id}} {{.State.StartedAt}}' "$(sandbox_container "$name")" "$(exit_container "$name")" 2> /dev/null) || as_sandbox=unread
    printf '%s engine %s\n%s sandbox %s\n' "$name" "$as_engine" "$name" "$(printf '%s' "$as_sandbox" | tr '\n' ' ')"
  done
}
say_agents() {
  sa_after=$(agents_state)
  if printf '%s\n' "$sa_after" | grep -Eq ' (engine|sandbox) unread$'; then
    echo 'Whether the Agents were left running or replaced could not be read from their containers.'
    return 0
  fi
  sa_total=0 sa_engines=0 sa_sandboxes=0
  for name in $(engine_names); do
    sa_total=$((sa_total+1))
    for sa_part in engine sandbox; do
      [ "$(printf '%s\n' "$1" | grep "^$name $sa_part ")" != "$(printf '%s\n' "$sa_after" | grep "^$name $sa_part ")" ] || continue
      if [ "$sa_part" = engine ]; then sa_engines=$((sa_engines+1)); else sa_sandboxes=$((sa_sandboxes+1)); fi
    done
  done
  if [ "$sa_engines$sa_sandboxes" = 00 ]; then
    echo 'The Agents were left running: this update replaced no Engine and no work sandbox.'
  else
    echo "The Agents were replaced: this update started $sa_engines of $sa_total Engines and $sa_sandboxes of $sa_total work sandboxes again, and left the rest running."
  fi
}
# An Engine counts as started only once its container reports healthy. Compose's --wait is not trusted alone: some Compose
# releases end it at the timeout with success while the Engine is still starting.
engine_start() {
  if engine_unchanged "$1"; then return 0; fi
  wait=${GTMWORKS_ENGINE_WAIT:-300}
  # The Engine's own key pair and its sandbox's host key are made or read before anything starts, so the sandbox it
  # starts with accepts exactly this Engine and its known_hosts already trusts the host key it will meet.
  sandbox_keys "$1" || return 1
  # A main Agent's copy of the plugin from a release before #1056 goes before this Engine's start reads plugins (#1056);
  # it is kept for a rollback to that release.
  stash_old_profile_plugin "$1" || return 1
  raise_sandbox_memory "$1" || return 1
  # One Company's Agents updated alone (#4492): the last asking whether they work, with nothing new let in, and the stop
  # right after it. Everything slow is behind it already.
  if [ -n "${agents_hold_seconds:-}" ]; then agents_hold "$1" "$agents_hold_seconds" || { agents_left=$?; return 1; }; fi
  case "${operation:-install}" in update|install)
    # A run that was cut off may have left this Engine's data half put back, or newer than the release that starts now.
    engine_data_back "$1" || return 1;;
  esac
  keep_engine_data "$1" || return 1
  engine_up_again_once "$1" || return 1
  container=$(engine_project "$1")
  healthy_within "$container" "$wait" || { echo "The Engine $container did not become healthy." >&2; return 1; }
}
# An Engine's containers started (#3411): Docker can answer a stop it asked of an old container with "tried to kill
# container, but did not receive an exit event", a passing fault that once turned an automatic update into one a person
# had to finish by hand. Such a stop is tried again once, when the container has stopped. The container can report its
# exit seconds after Docker gave up on it (16 s on 2026-12-15, #3532), so it is looked at again within the start's own
# budget: the first start, the looks and the one retry share the `wait` seconds the start was given, and the retry gets
# only what is left of them. Only one container named completely (12 or 64 hex characters) by every line that gave that
# answer, and by every other line that named a container it could not stop, is looked at; Docker must read it, as that
# container, stopped. Anything else (no name, two names, a name cut short, a read that fails, another container, one still
# running at the end of the budget, the same answer twice, any other failure) fails as before.
engine_up_again_once() {
  # Docker's answer goes to a file through descriptor 7 on Docker's own command, never by redirecting this shell's: an
  # interrupt's rollback runs while the start waits, and what it says must reach the person.
  up_log=$(mktemp) || return 1
  up_deadline=$(( $(date +%s) + wait ))
  exec 7> "$up_log"
  engine_errors_fd=7 up_status=0
  engine "$1" up -d --wait --wait-timeout "$wait" || up_status=$?
  engine_errors_fd=2
  exec 7>&-
  cat "$up_log" >&2
  if [ "$up_status" = 0 ]; then rm -f "$up_log"; return 0; fi
  if ! grep -q 'did not receive an exit event' "$up_log"; then rm -f "$up_log"; return 1; fi
  stuck=$(stuck_container "$up_log") || stuck=
  rm -f "$up_log"
  if [ -z "$stuck" ]; then
    echo "Docker did not stop a container of $(engine_project "$1"), and its answer does not name that one container completely, so the start is not tried again." >&2
    return 1
  fi
  step=${GTMWORKS_STOP_AGAIN_WAIT:-2}
  [ "$step" -ge 1 ] 2> /dev/null || step=1
  while :; do
    if [ $(( $(date +%s) + step )) -ge "$up_deadline" ]; then
      echo "Docker did not stop the container $stuck of $(engine_project "$1"), and it was not seen stopped since." >&2
      return 1
    fi
    sleep "$step"
    # Its full id and whether it runs, read together: a read that fails, or answers for another container, is not a stop.
    seen=$(docker inspect -f '{{.Id}} {{.State.Running}}' "$stuck" 2> /dev/null) || seen=
    seen_id=${seen%% *} seen_running=${seen#* }
    case $seen_id in *[!0-9a-f]*|'') seen_id= ;; esac
    if [ "${#seen_id}" != 64 ] || [ "$seen" != "$seen_id $seen_running" ]; then seen_id=; fi
    case $seen_id in
      "$stuck"*) ;;
      *)
        echo "Docker did not stop the container $stuck of $(engine_project "$1"), and it could not be read as that container since." >&2
        return 1;;
    esac
    case $seen_running in
      false) break;;
      true) ;;
      *)
        echo "Docker did not stop the container $stuck of $(engine_project "$1"), and it could not be read as that container since." >&2
        return 1;;
    esac
  done
  left=$(( up_deadline - $(date +%s) ))
  if [ "$left" -le 0 ]; then
    echo "Docker did not stop the container $stuck of $(engine_project "$1") within the start's time, so its start is not tried again." >&2
    return 1
  fi
  echo "Docker did not confirm a container of $(engine_project "$1") stopped; it has stopped now, so its start is tried again." >&2
  engine "$1" up -d --wait --wait-timeout "$left"
}
# The one container Docker said it could not stop for want of an exit event (#3532), from its answer in the file given:
# printed when every line with that answer names it, and every line that names a container it could not stop names the
# same one, each time completely (12 or 64 lowercase hex characters, then a colon). Fails otherwise, printing nothing.
stuck_container() {
  stuck_ids=$(grep 'did not receive an exit event' "$1" | while IFS= read -r stuck_line; do
    stuck_id=$(printf '%s\n' "$stuck_line" | sed -n 's/.*cannot stop container:\{0,1\} \([0-9a-f]*\): .*/\1/p')
    printf '%s\n' "${stuck_id:--}"
  done; grep 'cannot stop container' "$1" | sed -n 's/.*cannot stop container:\{0,1\} \([^ ]*\).*/\1/p' | sed 's/:$//')
  stuck_one=$(printf '%s\n' "$stuck_ids" | sort -u)
  case $stuck_one in *"
"*|''|-) return 1;; esac
  case ${#stuck_one} in 12|64) ;; *) return 1;; esac
  case $stuck_one in *[!0-9a-f]*) return 1;; esac
  printf '%s\n' "$stuck_one"
}
# Zero once the container reports healthy, within the seconds given.
healthy_within() {
  seconds=$2
  while [ "$(docker inspect -f '{{.State.Health.Status}}' "$1" 2> /dev/null)" != healthy ]; do
    seconds=$((seconds-1))
    [ "$seconds" -gt 0 ] || return 1
    sleep 1
  done
}
# One Engine stopped and removed with everything it made. Its folder and record go too; a record's removal is the caller's
# (it needs the database) and only ever a record no Company names.
engine_destroy() {
  slug=$1 volume=$2 network=$3
  engine "$slug" down -v --remove-orphans > /dev/null 2>&1 || true
  docker rm -f "$(engine_project "$slug")" "$(sandbox_container "$slug")" "$(exit_container "$slug")" "$(screen_driver_container "$slug")" > /dev/null 2>&1 || true
  docker volume rm "$volume" "$(engine_data_before "$volume")" "$(old_work_volume "$slug")" "$(host_key_volume "$slug")" > /dev/null 2>&1 || true
  remove_work_disk "$slug" || echo "The work disk of the Engine $slug could not be removed: $(work_disk_folder "$slug")" >&2
  docker network rm "$(work_network "$slug")" "$(exit_network "$slug")" > /dev/null 2>&1 || true
  # The app and the worker may have joined this Engine's network before a later step failed: detach them first, or the
  # network would be left behind and the same command run again would meet it.
  for service in web worker; do
    id=$(compose ps -q "$service" 2> /dev/null || true)
    [ -z "$id" ] || docker network disconnect -f "$network" "$id" > /dev/null 2>&1 || true
  done
  docker network rm "$network" > /dev/null 2>&1 || true
  rm -rf "$(engine_folder "$slug")"
}
first_engine_up() {
  adopt_engine_key || return 1
  key=$(engine_key)
  test -n "$key" || { echo 'The install has no Engine key: run sh scripts/install.sh.' >&2; return 1; }
  remove_old_engine || return 1
  engine_start first || return 1
  join_engine_network gtmworks-engine-first || return 1
}
# Update now's progress (#3098): the stage the update the updater runs is in, with what it has done of a known total,
# as scripts/get.sh reports its own stages (report_stage there): `file` writes .gtmworks-update-progress, which the
# updater reads when the update fails, and `row` also writes it on the update row the install owner's browser reads,
# only while that update runs. Only an update the updater runs asks for it (GTMWORKS_UPDATE_PROGRESS), and a write that
# fails changes nothing of the run.
report_stage() {
  [ "${operation:-}" = update ] || return 0
  case "${GTMWORKS_UPDATE_PROGRESS:-}" in file|row) ;; *) return 0;; esac
  printf '%s %s %s %s\n' "$1" "$2" "$3" "$4" > .gtmworks-update-progress 2> /dev/null || true
  [ "$GTMWORKS_UPDATE_PROGRESS" = row ] || return 0
  printf '%s\n' "update public.install_updates set stage=:'stage', stage_done=:'done'::int, stage_total=:'total'::int, stage_unit=:'unit', stage_at=now() where state='updating';" \
    | compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -v "stage=$1" -v "done=$2" -v "total=$3" -v "unit=$4" > /dev/null 2>&1 || true
}
# One Company's Agents updated by themselves (#4492, ADR 0058), run by the updater (scripts/get.sh follow_agents) as
# `agents <Engine> [<seconds>]`, for an Engine whose file names another release than the one the install runs whole.
#
# What an Agent does is the Engine's to say, and so is letting nothing new begin: Hermes's own emergency stop holds its
# Routines, its board and messages, its drain refuses new Runs, and the management listener's retirement permit refuses a
# private Conversation's next message and says in the same step that none is being answered. Each leaves running work
# alone. Measured on the pinned Engine: docs/engine-probes/agents-update.md. Work found under them lets all go again, and
# the Company is left for the next run. They hold through the start as well, so nothing runs on an Engine that is not
# whole; what came due meanwhile begins, once, when they are let go.
#
# The Engine's file from before is kept beside it (.env.before) from before the change until the new one is whole. While it
# is there the move is not finished: a failure, and the next run of the installer after a run that was cut off, puts it
# back and starts that release again, Engine and work sandbox together (agents_undo), or finishes the start of a new Engine
# that is up already (agents_undo_all). .held is there while something may
# still be held.
agents_hold_mark="gtmworks is updating this Company's Agents"
agents_hold_code='
import json, os, sys, time, urllib.error, urllib.request
sys.path[:0] = ["/opt/hermes", "/etc/hermes"]
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from agent import estop
from gateway.control_socket import query_gateway_control
from gateway.drain_control import write_drain_request
seconds, mark = float(sys.argv[1]), sys.argv[2]
home = Path(os.environ.get("HERMES_HOME") or "/opt/data").resolve()
spec = spec_from_file_location("listener", "/etc/hermes/listener-address.py")
listener = module_from_spec(spec)
spec.loader.exec_module(listener)
address = listener.install_network_address()
def ask(port, path, key, body=None):
    request = urllib.request.Request(f"http://{address}:{port}{path}", data=None if body is None else json.dumps(body).encode(),
                                     headers={"Authorization": f"Bearer {os.environ[key]}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=10) as answer:
            return json.loads(answer.read())
    except (urllib.error.URLError, OSError, ValueError):
        return {}
def gateway():
    before = query_gateway_control(home, "identify", timeout=3)
    work = query_gateway_control(home, "active-work", timeout=8)
    after = query_gateway_control(home, "identify", timeout=3)
    if not all(isinstance(one, dict) for one in (before, work, after)):
        return "unread"
    # One gateway, the one that serves this home, answered all three (scripts/engines-busy.mjs asks the same of the look).
    if any(before.get(key) != after.get(key) for key in ("pid", "start_time", "hermes_home")) or before.get("kind") != "hermes-gateway":
        return "unread"
    if not before.get("pid") or before["pid"] != work.get("pid") or before.get("hermes_home") != str(home):
        return "unread"
    active, units = work.get("active_agents"), work.get("active_work")
    if type(active) is not int or active < 0 or not isinstance(units, list):
        return "unread"
    return "working" if active or units else "idle"
def held():
    state = gateway()
    if state != "idle":
        return state
    permit = ask(9119, "/api/health/retirement", "HERMES_DASHBOARD_SESSION_TOKEN", {"action": "prepare"})
    if permit.get("ok") is True and permit.get("idle") is True:
        return "held"
    return "working" if permit.get("idle") is False else "unread"
if not estop.is_engaged():
    estop.engage(reason=mark)
write_drain_request(principal="gtmworks", suppress_notification=True)
draining = time.monotonic() + 15
while ask(8642, "/health/detailed", "API_SERVER_KEY").get("gateway_state") != "draining":
    if time.monotonic() > draining:
        print("unread")
        raise SystemExit
    time.sleep(0.3)
until = time.monotonic() + seconds
state = held()
while state == "working" and time.monotonic() < until:
    time.sleep(1)
    state = held()
print(state)
'
# Nothing new begins, and the Engine is stopped once nothing runs. What it found otherwise is the run's exit status, which
# scripts/get.sh follow_agents reads: 76 when an Agent works, 77 when the Engine could not say.
agents_hold() {
  # An Engine Docker names stopped runs nothing that a start could cut.
  case "$(docker inspect -f '{{.State.Status}}' "$(engine_project "$1")" 2> /dev/null)" in exited|created|dead) return 0;; esac
  ah_state=$(printf '%s\n' "$agents_hold_code" | docker exec -i -u hermes "$(engine_project "$1")" /opt/hermes/.venv/bin/python - "$2" "$agents_hold_mark" 2> /dev/null | tail -n 1) || ah_state=
  case "$ah_state" in
    held) docker stop "$(engine_project "$1")" > /dev/null 2>&1 || true; return 0;;
    working) echo "The Agents of $(engine_project "$1") wait: an Agent is working."; return 76;;
    *) echo "The Agents of $(engine_project "$1") wait: whether one works could not be read."; return 77;;
  esac
}
# Let go again, whatever state the Engine is in: the marks are files of its volume, and only gtmworks's own are taken. An
# emergency stop a person pressed stays.
agents_let_go() {
  al_volume=$(engine_line "$(engine_folder "$1")" ENGINE_VOLUME)
  docker run --rm --user 0 -v "$al_volume:/data" --entrypoint sh "$node_image" -ec '
    if grep -qsF "$1" /data/ESTOP; then rm -f /data/ESTOP; fi
    if grep -qsF "\"gtmworks\"" /data/.drain_request.json; then rm -f /data/.drain_request.json; fi
  ' sh "$agents_hold_mark"
}
# The release from before put back under one Company, and started again unless it runs as it was. An Engine that came up on
# the new version may have been given work since (a new process keeps the emergency stop alone), so it is asked as before any
# stop: one at work is left until the next run. One that cannot answer did not come up, and goes back. The mark that it was
# not finished goes last, so an undo that was cut off itself is done again.
agents_undo() {
  ag_folder=$(engine_folder "$1")
  agents_hold_seconds=
  ag_undone=0
  if [ -f "$ag_folder/.env.before" ]; then
    cp "$ag_folder/.env" "$ag_folder/.env.moved" && cp "$ag_folder/.env.before" "$ag_folder/.env.tmp" && mv "$ag_folder/.env.tmp" "$ag_folder/.env" || return 1
    # Agents that were only asked, and those no stop reached, still run as they did: nothing is started.
    case "${agents_left:-}" in
      76|77) ;;
      *) if ! engine_unchanged "$1"; then
          ag_asked=0
          agents_hold "$1" 60 || ag_asked=$?
          if [ "$ag_asked" = 76 ]; then mv "$ag_folder/.env.moved" "$ag_folder/.env"; agents_let_go "$1"; return 1; fi
          engine_start "$1" && sandbox_reachable "$1" || ag_undone=1
        fi;;
    esac
    rm -f "$ag_folder/.env.moved"
  fi
  agents_free "$1" || ag_undone=1
  [ "$ag_undone" = 0 ] && rm -f "$ag_folder/.env.before"
}
# A move that is whole: the Engine's file from before goes, then the Agents are let go.
agents_settle() {
  rm -f "$(engine_folder "$1")/.env.before"
  echo "The Agents of $(engine_project "$1") run the new version."
  agents_free "$1" || echo "The Agents of $(engine_project "$1") could not be let go again: the next run tries again." >&2
}
agents_free() { agents_let_go "$1" && rm -f "$(engine_folder "$1")/.held"; }
# What a run that was cut off left (the server restarted) is put right before anything else is done.
agents_undo_all() {
  for name in $(engine_names); do
    if [ -f ".engines/$name/.env.before" ]; then
      # The new Engine is up already: its work sandbox follows, which cuts nothing an Agent began on it meanwhile.
      if engine_unchanged "$name" engine && engine_start "$name" && sandbox_reachable "$name"; then agents_settle "$name"; continue; fi
      echo "An update of the Agents of $(engine_project "$name") did not finish: they go back to the version before, and are tried again later."
      agents_undo "$name" || echo "The Agents of $(engine_project "$name") are not back on the version before yet: the next run tries again." >&2
    elif [ -f ".engines/$name/.held" ]; then
      agents_free "$name" || echo "The Agents of $(engine_project "$name") could not be let go again: the next run tries again." >&2
    fi
  done
}
agents_update() {
  slug=$1
  case "$slug" in ''|*[!a-z0-9-]*) echo 'Usage: sh install.sh agents <Engine> [<seconds>]' >&2; return 1;; esac
  [ -f ".engines/$slug/.env" ] || { echo "This install has no Engine $slug." >&2; return 1; }
  { [ -s "$agents_release_file" ] && [ "$(cat .install-release 2> /dev/null)" = "$release_image" ]; } \
    || { echo 'This install does not run this release whole, so no Company of it is updated alone.' >&2; return 1; }
  agents_company=$slug agents_left=1
  # From here a signal undoes it; a run that dies leaves .env.before to the next one.
  trap 'agents_undo "$agents_company" || true; exit 1' HUP INT TERM
  : > ".engines/$slug/.held"
  cp ".engines/$slug/.env" ".engines/$slug/.env.tmp" && mv ".engines/$slug/.env.tmp" ".engines/$slug/.env.before" || return 1
  agents_hold_seconds=${2:-0}
  if set_engine_release "$slug" "$agents_release_file" && engine_start "$slug" && sandbox_reachable "$slug"; then
    trap 'exit 1' HUP INT TERM
    agents_settle "$agents_company"
    drop_old_agents_releases
    return 0
  fi
  ag_back=0
  agents_undo "$agents_company" || ag_back=1
  trap 'exit 1' HUP INT TERM
  if [ "$ag_back" = 1 ]; then echo "The Agents of $(engine_project "$agents_company") are not back on the version before yet: the next run tries again." >&2; return 1; fi
  [ "$agents_left" != 1 ] || echo "The Agents of $(engine_project "$agents_company") did not start on the new version: they run the version before again." >&2
  return "$agents_left"
}
# Every Engine the install has, the first one included: an update starts each from its own folder after the release's
# template replaced the one on disk, so a release that pins another Engine image recreates every Company's Engine with
# its data volume, its key and its network, and no Company is left on an old Engine (#386). A Company whose Agents the
# update does not change keeps its Engine and work sandbox running (engine_unchanged, #4490). One Engine that does not start
# does not hide the others (#378, C8): every Engine is tried, the app and the worker join the network of each that
# started, and the run fails if any did not.
engines_up() {
  # Update now's progress (#3098): the Engines started of all of them, the first one included.
  engines_total=1
  for name in $(engine_names); do [ "$name" = first ] || engines_total=$((engines_total+1)); done
  engines_done=0
  report_stage start 0 "$engines_total" engines
  # A previous release's worker can still write the per-profile plugin copy this update removes before an Engine starts
  # (#1056): it is stopped for the Engines' start, and the app start below brings this release's worker back. A failed run
  # starts it again in the exit handler. An update that replaces no Engine leaves it running until then (#4490).
  if ! no_engine_changes && [ -n "$(compose ps -q worker 2> /dev/null)" ]; then
    # shellcheck disable=SC2046 # one container ID per word
    note_stopped $(compose ps -q worker) || return 1
    worker_stopped=yes
    compose stop worker || return 1
  fi
  failed=0
  if first_engine_up; then
    started_engines="$started_engines first"
    engines_done=$((engines_done+1))
    report_stage start "$engines_done" "$engines_total" engines
  else
    echo "The Engine $(engine_project first) did not start." >&2
    failed=1
  fi
  for name in $(engine_names); do
    [ "$name" != first ] || continue
    if engine_start "$name"; then
      started_engines="$started_engines $name"
      join_engine_network "$(engine_network_of "$name")" || failed=1
      engines_done=$((engines_done+1))
      report_stage start "$engines_done" "$engines_total" engines
    else
      echo "The Engine $(engine_project "$name") did not start." >&2
      failed=1
    fi
  done
  [ "$failed" -eq 0 ]
}
# The previous release's own Engine files, kept when an update starts and before anything replaces them (ADR 0023): an
# update whose Engines or work sandboxes do not all start puts them back, and so does one that fails before its Engines
# start (#554). Nothing is kept for an install that has none.
keep_previous_engine() {
  # A snapshot another run already keeps stays while it is still the release these Engines run (#3358): one an update left
  # when it was killed hard (clear_lock_folder keeps it over the runs since) is not taken again from the files that update
  # had put on disk.
  if previous_engine_kept; then return 0; fi
  # What such a run left on disk must be one release before it is kept as the previous one (#3358).
  refuse_plugin_not_one_release || return 1
  mkdir -p .install-lock/previous-engine
  for file in scripts/engine-*; do
    [ -f "$file" ] || continue
    cp "$file" .install-lock/previous-engine/ || return 1
  done
  # The plugin the previous release mounts comes back with its Engine files on a rollback (#1056): the new image's lib
  # replaces it on disk, and the old template mounts the old plugin.
  rm -rf .install-lock/previous-engine/gtmworks-plugin
  if [ -d lib/engine/gtmworks-plugin ]; then
    cp -R lib/engine/gtmworks-plugin .install-lock/previous-engine/gtmworks-plugin || return 1
    # The installer runs under umask 077; the Engine's user (10000) must read the plugin its Engine mounts.
    chmod -R a+rX .install-lock/previous-engine/gtmworks-plugin || return 1
    : > .install-lock/previous-engine/plugin-kept || return 1
  else
    rm -f .install-lock/previous-engine/plugin-kept
  fi
  # And the package its template mounts (#3206), byte for byte as its Engines loaded it: a rollback puts the previous
  # plugin back with the revision it was written with, never one this release computes. A previous release from before
  # #3206 mounts its source folder and has none.
  rm -rf .install-lock/previous-engine/gtmworks-plugin-package
  if [ -f "$plugin_package/plugin.yaml" ]; then
    cp -R "$plugin_package" .install-lock/previous-engine/gtmworks-plugin-package || return 1
    chmod -R a+rX .install-lock/previous-engine/gtmworks-plugin-package || return 1
  fi
  # Each Engine's plugin revision and mounted files' revision (#4499), as its file holds them before this release's update
  # overwrites them: the rollback puts them back with the files, so a retried update changes the service definition and
  # recreates the Engine (#1056).
  : > .install-lock/previous-engine/plugin-revisions || return 1
  : > .install-lock/previous-engine/files-revisions || return 1
  : > .install-lock/previous-engine/template-revisions || return 1
  : > .install-lock/previous-engine/sandbox-revisions || return 1
  for name in $(engine_names); do
    printf '%s=%s\n' "$name" "$(engine_plugin_revision "$name")" >> .install-lock/previous-engine/plugin-revisions || return 1
    printf '%s=%s\n' "$name" "$(engine_named_files_revision "$name")" >> .install-lock/previous-engine/files-revisions || return 1
    # And the folder it runs from, with its work sandbox's image (#4492).
    printf '%s=%s\n' "$name" "$(engine_line ".engines/$name" ENGINE_TEMPLATE)" >> .install-lock/previous-engine/template-revisions || return 1
    printf '%s=%s\n' "$name" "$(engine_line ".engines/$name" ENGINE_SANDBOX_IMAGE)" >> .install-lock/previous-engine/sandbox-revisions || return 1
  done
  keep_previous_release || return 1
  keep_sandbox_parts
}
# The snapshot an update keeps is still the release these Engines run when every revision it kept is the one that Engine's
# file names (#3358): an update that was killed after its own files reached the disk is not that release, and a rollback
# from its snapshot would start the Engines with plugin files that are not the ones their files name.
previous_engine_kept() {
  record=.install-lock/previous-engine/plugin-revisions
  [ -f .install-lock/previous-engine/engine-template.yml ] && [ -f "$record" ] || return 1
  while IFS='=' read -r name revision; do
    [ -n "$name" ] || continue
    [ "$revision" = "$(engine_plugin_revision "$name")" ] || return 1
  done < "$record"
  # A snapshot an installer from before #4499 kept has no revision of the mounted files.
  record=.install-lock/previous-engine/files-revisions
  [ -f "$record" ] || return 0
  while IFS='=' read -r name revision; do
    [ -n "$name" ] || continue
    [ "$revision" = "$(engine_named_files_revision "$name")" ] || return 1
  done < "$record"
}
# The files on disk are one release before they are kept as the previous one (#3358): an update killed between the copy of
# its plugin package and the write of its revision into every Engine's file leaves one release's plugin beside another's
# revisions, and the update stops with a sentence, before anything changes, rather than keep what a rollback cannot
# restore. So does one killed between two Engines' files, which leaves them naming two revisions of the mounted files
# (#4499): every run writes the same one into each.
refuse_plugin_not_one_release() {
  stated=$(plugin_release_revision)
  # A release from before #3206 mounts its source folder and holds no package: its own plugin.yaml states the revision.
  [ -n "$stated" ] || stated=$(sed -n 's/.*Revision \([0-9a-f]\{12\}\)\..*/\1/p' lib/engine/gtmworks-plugin/plugin.yaml 2> /dev/null | head -n 1)
  # A release install runs the install.sh it holds where it stands; a source checkout runs scripts/install.sh (#3358).
  if [ -n "$release_image" ]; then installer='sh install.sh'; else installer='sh scripts/install.sh'; fi
  for name in $(engine_names); do
    # An Engine that runs from a folder of its own (#4492) is one release by itself, whatever these files are.
    [ "$(engine_template_of "$name")" = "$engine_template" ] || continue
    named=$(engine_plugin_revision "$name")
    [ "$named" = "$stated" ] || {
      echo "The files on disk are not one release: $(engine_folder "$name")/.env names the plugin revision ${named:-none}, and the plugin package on disk states ${stated:-none}. Nothing was changed. Run the install command ($installer) to finish the files on disk, or restore a backup ($installer restore <archive>), then run the update again." >&2
      return 1
    }
  done
  files_named=
  for name in $(engine_names); do
    [ "$(engine_template_of "$name")" = "$engine_template" ] || continue
    # The mark before the value tells an Engine whose file names none from no Engine read yet.
    files_named=${files_named:-=$(engine_named_files_revision "$name")}
    [ "$files_named" = "=$(engine_named_files_revision "$name")" ] || {
      echo "The files on disk are not one release: the Engines' files in .engines name different revisions of the settings the Engines mount. Nothing was changed. Run the install command ($installer) to finish the files on disk, or restore a backup ($installer restore <archive>), then run the update again." >&2
      return 1
    }
  done
}
# The release the install records it runs, kept beside the previous Engine files (#583; its name is no engine-* file, so
# it never goes to scripts/): a release update removes the record while its files are on disk, and an update whose Engines
# go back records that release again once they all run, so its own installer backs up and restores without the update
# that just failed. A run that fails before its Engines start, or whose Engines do not all come back, records none: the
# files on disk stay the failed release's until an update with either release's files runs.
keep_previous_release() {
  [ ! -f .install-release ] || cp .install-release .install-lock/previous-engine/install-release
}
previous_release_recorded_again() {
  [ ! -f .install-lock/previous-engine/install-release ] || cp .install-lock/previous-engine/install-release .install-release
}
# The previous release's own Engine files back on disk, exactly as keep_previous_engine kept them (#554): each one kept
# comes back and every other scripts/engine-* the update brought goes, so that release's Engines, its `company add`, its
# restore and the next update's keep_previous_engine read its own template; an install whose previous release had none
# is left with none. The work sandbox image this run made is dropped, and when this run rebuilt a source build's tag, the
# previous image, kept under its own name, gets the tag back. Nothing changes when no update kept the files.
previous_engine_files_back() { previous_engine_files_kept_back && new_engine_files_removed; }
previous_engine_files_kept_back() {
  [ -d .install-lock/previous-engine ] || return 0
  for file in .install-lock/previous-engine/engine-*; do
    [ -f "$file" ] || continue
    cp "$file" scripts/ || return 1
  done
  # The plugin the previous release's template mounts comes back with them; a previous release with none takes this
  # release's out, as its template never mounts one (#1056). The files go into the folder itself: an Engine may still
  # have it bind-mounted (the rollback is repeated after its own failure), and a replaced folder leaves that mount on the
  # old one, where the new files are not.
  if [ -f .install-lock/previous-engine/plugin-kept ]; then
    mkdir -p lib/engine/gtmworks-plugin || return 1
    find lib/engine/gtmworks-plugin -mindepth 1 -exec rm -rf {} + || return 1
    cp -R .install-lock/previous-engine/gtmworks-plugin/. lib/engine/gtmworks-plugin/ || return 1
    # The install's umask 077 must not reach the files the Engine's user reads (#1056).
    chmod -R a+rX lib/engine/gtmworks-plugin || return 1
  else
    rm -rf lib/engine/gtmworks-plugin
  fi
  # Its package comes back the same way, into the folder itself (#3206); a previous release from before #3206 mounts its
  # source folder above, and this release's package goes.
  if [ -d .install-lock/previous-engine/gtmworks-plugin-package ]; then
    mkdir -p "$plugin_package" || return 1
    find "$plugin_package" -mindepth 1 -exec rm -rf {} + || return 1
    cp -R .install-lock/previous-engine/gtmworks-plugin-package/. "$plugin_package/" || return 1
    chmod -R a+rX "$plugin_package" || return 1
  else
    rm -rf "${plugin_package:?}"
  fi
  # Each Engine's own file takes its previous plugin revision and mounted files' revision (#4499) back, so the rollback
  # starts the previous plugin and settings, and a retried update sees the revision change again (#1056).
  for kind in plugin files template sandbox; do
    record=.install-lock/previous-engine/$kind-revisions
    [ -f "$record" ] || continue
    case "$kind" in plugin) line=ENGINE_PLUGIN_REVISION;; files) line=ENGINE_FILES_REVISION;; template) line=ENGINE_TEMPLATE;; *) line=ENGINE_SANDBOX_IMAGE;; esac
    while IFS='=' read -r name revision; do
      [ -n "$name" ] || continue
      [ -f "$(engine_folder "$name")/.env" ] || continue
      set_engine_line "$name" "$line" "$revision" || return 1
    done < "$record"
  done
  rm -f .install-lock/work-sandbox-image
  if [ -f .install-lock/work-sandbox-rebuilt ] && [ "$(cat .work-sandbox-image 2> /dev/null)" = "$work_sandbox_tag" ]; then
    docker tag "$work_sandbox_tag-previous" "$work_sandbox_tag" || return 1
  fi
}
# The Engine files the update brought go only once no Engine of this release can start again on them: a container that
# restarts with a bind source gone gets a folder Docker makes in its place, which the next update cannot copy over. That
# empty folder goes too, as nothing of the previous release is ever a folder there.
new_engine_files_removed() {
  [ -d .install-lock/previous-engine ] || return 0
  for file in scripts/engine-*; do
    [ -e "$file" ] || continue
    [ ! -f ".install-lock/previous-engine/${file#scripts/}" ] || continue
    if [ -d "$file" ]; then rmdir "$file" || return 1; else rm -f "$file" || return 1; fi
  done
}
# The work sandboxes' volumes and networks the install already has, listed beside the kept Engine files before the update
# makes anything (#479), so an update that goes back removes only the ones it made itself. A list Docker could not give
# stops the update before anything changes: an empty list read as "none existed" would remove what was there.
keep_sandbox_parts() {
  volumes=$(docker volume ls -q) || return 1
  networks=$(docker network ls --format '{{.Name}}') || return 1
  # A work folder and its work network share one name, so each line says which it is.
  { printf '%s\n' "$volumes" | sed -n -e 's/^gtmworks-work-/volume &/p' -e 's/^gtmworks-sandbox-hostkey-/volume &/p'
    printf '%s\n' "$networks" | sed -n -e 's/^gtmworks-work-/network &/p' -e 's/^gtmworks-exit-/network &/p'; } > .install-lock/previous-engine/sandbox-parts
}
# What a failed update made for the work sandboxes, removed once the previous release's Engines are back (#479), when that
# release runs none (it recorded no sandbox image): every Company's sandbox and exit container, the sandbox key this
# update made in an Engine's volume (so the next update copies that Engine's old Library into its work folder again, as
# sandbox_keys does for an Engine with no key), and each work folder, host-key volume, work network and exit network
# the install did not have when the update began. A previous release that runs sandboxes has just started its own from
# these parts, so they stay. What Docker would not remove is named, with how to remove it; the Engines that came back
# keep serving either way.
remove_new_sandbox_parts() {
  record=.install-lock/previous-engine/sandbox-parts
  [ -z "$(work_sandbox_ref)" ] || return 0
  left=
  for name in $(engine_names); do
    docker rm -f "$(sandbox_container "$name")" "$(exit_container "$name")" "$(screen_driver_container "$name")" > /dev/null 2>&1 || true
    if grep -qxF "$name" .install-lock/sandbox-keys-made 2> /dev/null; then
      volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$(engine_folder "$name")/.env")
      if [ -n "$volume" ]; then
        # The node image the installer already ran: a host that cannot pull still has it.
        docker run --rm --user 0 --entrypoint sh -v "$volume:/data" "$node_image" -ec '
          rm -rf /data/ssh
          if [ -f /data/.ssh/known_hosts ]; then
            grep -v "^\[sandbox\]:2222 " /data/.ssh/known_hosts > /data/.ssh/known_hosts.kept || true
            if [ -s /data/.ssh/known_hosts.kept ]; then cat /data/.ssh/known_hosts.kept > /data/.ssh/known_hosts; else rm -f /data/.ssh/known_hosts; fi
            rm -f /data/.ssh/known_hosts.kept
            rmdir /data/.ssh 2> /dev/null || true
          fi' > /dev/null 2>&1 || left="$left the folder ssh in the volume $volume (docker run --rm -v $volume:/data $node_image rm -rf /data/ssh),"
      fi
    fi
    # An update begun with no list removes no volume or network it cannot tell apart.
    [ -f "$record" ] || continue
    # A work folder of the previous layout (a plain volume); one on a work disk goes with its disk (remove_new_work_disks).
    for part in "$(old_work_volume "$name")" "$(host_key_volume "$name")"; do
      grep -qxF "volume $part" "$record" || ! docker volume inspect "$part" > /dev/null 2>&1 \
        || docker volume rm "$part" > /dev/null 2>&1 || left="$left the volume $part (docker volume rm $part),"
    done
    for part in "$(work_network "$name")" "$(exit_network "$name")"; do
      grep -qxF "network $part" "$record" || ! docker network inspect "$part" > /dev/null 2>&1 \
        || docker network rm "$part" > /dev/null 2>&1 || left="$left the network $part (docker network rm $part),"
    done
  done
  [ -z "$left" ] || echo "What this update made for the work sandboxes could not all be removed, and an update run again keeps it as it is: remove${left%,}; then run the update again." >&2
}
# An update whose Engines or work sandboxes did not all start (ADR 0023): the previous release's own Engine files go back,
# and every Engine starts again from them, without the containers this release's template added beside it (each
# Company's sandbox and exit). The previous release's app and worker were never replaced and keep serving, on a schema it
# was built for, since the cutover had not run; their networks to each Engine are the Engines' own and stay. Non-zero when
# there were no files to put back or an Engine did not start from them.
restore_previous_engine() {
  [ -f .install-lock/previous-engine/engine-template.yml ] || return 1
  # The work disks this update made go first, with the image this run recorded still at hand to unmount them (#507).
  remove_new_work_disks
  # The sandboxes start again from the image the previous run recorded, never the one this run made: a release names it
  # by digest, and a source build kept it under the -previous name before rebuilding the tag. The files this release
  # brought stay until every Engine runs from the previous ones, as an Engine of this release may restart meanwhile.
  previous_engine_files_kept_back || return 1
  # Each Engine's data from before the update first (#4864): the release before cannot read what a newer Hermes left.
  # One whose data is not back does not start on the other's: its copy stays, named, for the run after.
  data_left=
  for name in $(engine_names); do engine_data_back "$name" || data_left="$data_left $name"; done
  # A release before #1056 loads its plugin from the profile; the copy this update took out goes back before its Engine
  # starts (#1056).
  restore_stashed_profile_plugins || return 1
  restored=0
  for name in $(engine_names); do
    case " $data_left " in *" $name "*) restored=1; continue;; esac
    # Each sandbox gets its own Engine's key again, as engine_start gives it: the key last read belongs to another Company.
    # A previous release from before the sandbox recorded no image and starts none, so it reads no key.
    sandbox_key=
    if [ -n "$(work_sandbox_ref)" ]; then sandbox_keys "$name" || { restored=1; continue; }; fi
    engine "$name" up -d --remove-orphans --wait --wait-timeout 300 || { restored=1; continue; }
    # A restored sandbox counts only once its own Engine reaches it over SSH: its health check sees the port, not the key.
    if [ -n "$sandbox_key" ]; then sandbox_reachable "$name" > /dev/null 2>&1 || restored=1; fi
    drop_engine_data_before "$name" || true
  done
  # An Engine that did not start from the previous files may still be this release's: its files then stay for it, and
  # the install command run again puts them back.
  if [ "$restored" -eq 0 ]; then new_engine_files_removed || restored=1; fi
  remove_new_sandbox_parts
  return "$restored"
}
# Every Engine stopped before its data volume is copied: a live Engine writes under its volume while the archive reads
# it, and a restore replaces what is in it (#386).
engine_stop() {
  for name in $(engine_names); do
    # Its sandbox too (#399): it writes the Company's work folder, which a backup copies and a restore replaces.
    docker stop "$(engine_project "$name")" "$(sandbox_container "$name")" > /dev/null 2>&1 || true
  done
  [ -f "$(engine_folder first)/.env" ] || docker stop "$(engine_project first)" > /dev/null 2>&1 || true
}
# A stop Docker did not carry out is named, and the backup or restore stops before it copies or replaces a volume a live
# Engine still writes to (#378, C9; #1805). What was stopped starts again from the exit handler, and nothing is written or
# replaced. The closing words name the operation, and are the backup's when none is given. A container that outlasts
# Docker's kill window fails its stop while dockerd is still killing it, and exits seconds later: each is read again for
# up to GTMWORKS_STOP_WAIT seconds (60 by default) before it counts as still running (#1804).
engines_stopped() {
  stopped_message=${1:-Nothing was archived, and what was stopped starts again.}
  seconds=${GTMWORKS_STOP_WAIT:-60}
  until engines_all_stopped; do
    [ "$seconds" -gt 0 ] || {
      echo "This Engine or work sandbox did not stop:$running. $stopped_message" >&2
      return 1
    }
    sleep 1
    seconds=$((seconds-1))
  done
}
# Zero once every Engine and sandbox reads stopped; otherwise the ones that do not are left in $running.
engines_all_stopped() {
  running=
  for name in $(engine_names); do
    for container in "$(engine_project "$name")" "$(sandbox_container "$name")"; do
      # A container Docker does not list is stopped; one it lists but cannot report on is not known to be stopped.
      listed=$(docker ps -aq --filter "name=^${container}$" 2> /dev/null) || { running="$running $container"; continue; }
      [ -n "$listed" ] || continue
      state=$(docker inspect -f '{{.State.Running}}' "$container" 2> /dev/null) || state=unknown
      [ "$state" = false ] || running="$running $container"
    done
  done
  [ -z "$running" ]
}
# An install the previous release made runs its one Engine in a `hermes` container of the install project and has no
# Engine folder (#385): this release's backup would take no Engine data and its restore would take the Engine away, so
# both refuse before stopping anything and name the update that moves the Engine into its own container first
# (#378, C6). An install whose move by an earlier release stopped after its Engine folder was written still runs that
# container, and is the same install: this release has no code that moves an Engine out of it (#1349), so every run
# that would is refused before it changes anything. A stopped one beside an Engine folder is a container an earlier
# move left behind, which remove_old_engine takes away.
previous_release_engine() {
  old=$(docker ps -aq --filter 'label=com.docker.compose.project=gtmworks-install' \
    --filter 'label=com.docker.compose.service=hermes' 2> /dev/null) || return 1
  [ -n "$old" ] || return 1
  [ -f "$(engine_folder first)/.env" ] || return 0
  running=$(docker ps -q --filter 'label=com.docker.compose.project=gtmworks-install' \
    --filter 'label=com.docker.compose.service=hermes' 2> /dev/null) || return 1
  [ -n "$running" ]
}
# Since #1296 this release, and every one after it, drops tables an install backs up first (#1295), and that backup cannot
# hold the Engine the one-Engine release runs in its old container. Such an install is refused before anything is pulled,
# replaced or migrated, as the other refusals before an update are, so its own files and the release it records stay as
# they were; v0.3.0 is the release that moves it to its own Engine (Omar, PR #1314). backup_before_drop refuses it too, for
# an update whose installer was downloaded.
refuse_one_engine_update() {
  previous_release_engine || return 0
  echo "This install still runs its one Engine in its old container, and this release drops tables only after a backup that cannot hold that Engine. Nothing was changed, and the release you run keeps serving: update to v0.3.0 first, then run this update again." >&2
  return 1
}
refuse_previous_release_engine() {
  previous_release_engine || return 0
  echo 'This install still runs the Engine the previous release made. Run sh install.sh update first, then run this again.' >&2
  return 1
}
# A new Engine's key: 64 hex characters, the shape the install's own key has, generated here and kept in the Engine's own
# folder file (owner-only) and encrypted in its record. It is never printed.
new_engine_key() { od -An -N32 -tx1 /dev/urandom | tr -d ' \n'; }
# `gtmworks sign-in claude --company <id-or-name>` (#384, ADR 0018): Claude's sign-in is the Engine's own, run in that
# Company's Engine on its root profile, which lends it to every Agent of the Company. The Engine's address in the record
# names its container (scripts/engine-template.yml), so the command runs in that container only; an address whose whole
# value is not an Engine of this install is refused. The sign-in asks for a pasted code, so stdin stays open.
sign_in() {
  provider=${1:-}
  shift || true
  company_name=
  while [ $# -gt 0 ]; do
    case "$1" in --company) [ $# -ge 2 ] || break; company_name=$2; shift;; esac
    shift
  done
  [ "$provider" = claude ] || { echo 'gtmworks sign-in signs in claude.' >&2; return 1; }
  test -n "$company_name" || { echo 'gtmworks sign-in claude needs --company <id-or-name>.' >&2; return 1; }
  company_engine "$company_name" || return 1
  echo "Signing $name in to Claude on its Engine: $host. One account serves one Company."
  if [ -t 0 ]; then tty=-t; else tty=; fi
  docker exec -i $tty -u hermes "$host" hermes auth add anthropic --type oauth --no-browser
}
# The one Company a person names by id or exact name, and its Engine's container (`host`) and name (`name`), from the
# install's database. The Engine's address names its container (scripts/engine-template.yml); an address whose whole
# value is not an Engine of this install is refused.
company_engine() {
  company_name=$1
  test -f .env.install || { echo 'Install first.' >&2; return 1; }
  rows=$(printf '%s\n' "select e.address,c.name from public.companies c join public.company_engines e on e.id=c.engine_id where c.id::text=:'company' or lower(c.name)=lower(:'company') order by c.id limit 2;" \
    | compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -v company="$company_name") \
    || { echo "Could not read this install's Companies: is gtmworks running? See gtmworks status." >&2; return 1; }
  count=$(printf '%s\n' "$rows" | grep -c . || true)
  [ "$count" -ne 0 ] || { echo "No Company in this install is named $company_name. Pass the Company's id or its exact name." >&2; return 1; }
  [ "$count" -eq 1 ] || { echo "More than one Company in this install is named $company_name. Pass the Company's id instead." >&2; return 1; }
  address=${rows%%|*} name=${rows#*|}
  printf '%s\n' "$address" | grep -Eq '^http://gtmworks-engine-[a-z0-9-]+:8642$' \
    || { echo "The Engine record of $name names no Engine of this install. Nothing was changed." >&2; return 1; }
  host=${address#*://} host=${host%%:*}
}

company_usage() {
  echo 'Usage: gtmworks company add --name <Company> [--owner <email>] [--memory <size>] [--cpus <number>] [--disk <size>] | gtmworks company limits <Company> [--memory <size>] [--cpus <number>] [--disk <size>] | gtmworks company link <Company> | gtmworks company password-link <Company> --email <email> | gtmworks company list' >&2
  exit 1
}
# `gtmworks company add` (#382, #383, ADR 0018, 0019): one new Company, its Engine made from the template with its own
# volume, key and network. A named existing Person is checked before anything exists; with no --owner the Company's name is
# held behind a first-Owner link whose secret is printed once, after `#`. The Engine is made and waited on before either;
# a failure removes everything this command made, in one plain line, so the same command can be run again.
company_add() {
  company_name= owner_email= has_owner=no memory= cpus= disk=
  while [ $# -gt 0 ]; do
    case "$1" in
      --name) [ $# -ge 2 ] || company_usage; company_name=$2; shift;;
      --owner) [ $# -ge 2 ] || company_usage; owner_email=$2; has_owner=yes; shift;;
      --memory) [ $# -ge 2 ] || company_usage; memory=$2; shift;;
      --cpus) [ $# -ge 2 ] || company_usage; cpus=$2; shift;;
      --disk) [ $# -ge 2 ] || company_usage; disk=$2; shift;;
      *) company_usage;;
    esac
    shift
  done
  test -n "$company_name" || company_usage
  check_limits "$memory" "$cpus" "$disk" || return 1
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  # A versioned restore replaces the install over several installer runs and holds .install-restore while it does
  # (#378, C5): a Company made between its safety backup and the replacement would be lost without being in that backup,
  # so this refuses until the restore has finished.
  if [ -f .install-restore ] && ! flock -n .install-restore true > /dev/null 2>&1; then
    echo 'A restore is running: wait for it to finish, then run this again.' >&2
    return 1
  fi
  # The Owner and the name are checked in the database before an Engine, a folder or a record is made.
  set -- --name "$company_name"
  [ "$has_owner" = no ] || set -- "$@" --owner "$owner_email"
  slug=$(compose exec -T web node scripts/company-add.mjs check "$@") || return 1
  slug=$(printf '%s\n' "$slug" | tail -n 1)
  case "$slug" in ''|*[!a-z0-9-]*) echo "The Company's Engine folder name is not usable: $slug" >&2; return 1;; esac
  volume=$(engine_project "$slug")
  network=$(engine_project "$slug")
  address="http://$(engine_project "$slug"):8642"
  key=$(new_engine_key)
  # Anything that ends this command before the Company's ownership is committed takes back what the command made (#378,
  # C10): the Engine's container, volume, network and folder, and any record waiting for a Company. The Engine's folder is
  # the first thing made, so the rollback is in place before it. The interrupt trap is set back once the Company is made.
  add_slug=$slug add_address=$address add_volume=$volume add_network=$network add_started=no
  # An Engine a Company already names is never taken back: a signal after the Company was made, or a record that cannot
  # be read, keeps it and says so; only a record no Company holds goes with its Engine.
  rollback_add() {
    [ -n "$add_slug" ] || return 0
    # Once the add has started in the web container it can still register the Engine and make the Company after this
    # command is interrupted, so from then on an interrupt keeps the Engine and leaves the answer to `company list`.
    if [ "$add_started" = yes ]; then
      echo "The Engine $(engine_project "$add_slug") stays: its Company may be made. Run gtmworks company list to see its state." >&2
      add_slug=
      return 0
    fi
    held=$(compose exec -T web node scripts/company-add.mjs drop --address "$add_address" 2> /dev/null) || held=unknown
    if [ "$held" = removed ]; then
      engine_destroy "$add_slug" "$add_volume" "$add_network" || true
    else
      echo "The Engine $(engine_project "$add_slug") stays: a Company may already be made on it. Run gtmworks company list to see its state." >&2
    fi
    add_slug=
  }
  trap 'rollback_add; exit 1' HUP INT TERM
  { write_engine_env "$slug" "$key" "$volume" "$network" && write_limits "$slug" "$memory" "$cpus" "$disk"; } || {
    rollback_add
    echo "Company \"$company_name\" was not made: its Engine's folder could not be written. Nothing was left behind."
    return 1
  }
  if ! engine_start "$slug" >&2; then
    rollback_add
    echo "Company \"$company_name\" was not made: its Engine or its work sandbox did not start. Nothing was left behind; run the same command again."
    return 1
  fi
  # The sandbox is part of what this command makes (#396): its Engine reaches it before anything is announced.
  if ! sandbox_reachable "$slug"; then
    rollback_add
    echo "Company \"$company_name\" was not made: its work sandbox could not be reached from its Engine. Nothing was left behind; run the same command again."
    return 1
  fi
  if ! join_engine_network "$network"; then
    rollback_add
    echo "Company \"$company_name\" was not made: the app could not join its Engine's network. Nothing was left behind; run the same command again."
    return 1
  fi
  # One add for both paths: the Owner is the only difference, and a failure removes what this command made (#378, C11): a
  # record a Company names means the Company was made, so its Engine stays and this says what the install holds.
  set -- --name "$company_name" --address "$address" --slug "$slug"
  add_started=yes
  [ "$has_owner" = no ] || set -- "$@" --owner "$owner_email"
  if ! ENGINE_ADDRESS="$address" ENGINE_KEY="$key" compose exec -T -e ENGINE_ADDRESS -e ENGINE_KEY web \
    node scripts/company-add.mjs add "$@"; then
    added=
    if added=$(compose exec -T web node scripts/company-add.mjs drop --address "$address" 2> /dev/null); then :; else added=unknown; fi
    case "$added" in
      held)
        add_slug=
        echo "Company \"$company_name\" was made on its own Engine ($(engine_project "$slug")): its Engine stays. Run gtmworks company list to see its state."
        return 1;;
      removed)
        add_slug=
        engine_destroy "$slug" "$volume" "$network"
        echo "Company \"$company_name\" was not made. Nothing was left behind; run the same command again."
        return 1;;
      *)
        add_slug=
        echo "The Company \"$company_name\" could not be read back after a failure, so its Engine ($(engine_project "$slug")) stays. Run gtmworks company list to see its state."
        return 1;;
    esac
  fi
  add_slug=
  trap 'exit 1' HUP INT TERM
  if [ "$has_owner" = yes ]; then
    echo "Company \"$company_name\" is made on its own Engine ($(engine_project "$slug")). Its Administrator is $owner_email."
  else
    echo "Company \"$company_name\" is waiting for its first Administrator on its own Engine ($(engine_project "$slug")). Send the first-Administrator link above; it works once."
  fi
}
# `gtmworks company link` (#383, ADR 0019): a fresh first-Owner link for a Company still waiting, which ends the earlier one.
company_link() {
  company_name=${1:-}
  test -n "$company_name" || company_usage
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  # A link written between a restore's safety backup and its replacement would stop working, or bring back an older one.
  if [ -f .install-restore ] && ! flock -n .install-restore true > /dev/null 2>&1; then
    echo 'A restore is running: wait for it to finish, then run this again.' >&2
    return 1
  fi
  compose exec -T web node scripts/company-add.mjs link --name "$company_name"
}
# `gtmworks company password-link <Company> --email <email>` (#955, ADR 0019): a password link for an Administrator of the
# Company, printed once by the server. It is the way back in for a Company's last Administrator and for the install owner,
# whose link no Administrator makes from the Team page (#915); the script refuses a Person who is not an Administrator
# there, and only the secret's hash reaches the database.
company_password_link() {
  company_name=${1:-} email=
  [ $# -gt 0 ] && shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --email) [ $# -ge 2 ] || company_usage; email=$2; shift;;
      *) company_usage;;
    esac
    shift
  done
  test -n "$company_name" && [ -n "$email" ] || company_usage
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  # A link written between a restore's safety backup and its replacement would stop working, or bring back an older one.
  if [ -f .install-restore ] && ! flock -n .install-restore true > /dev/null 2>&1; then
    echo 'A restore is running: wait for it to finish, then run this again.' >&2
    return 1
  fi
  compose exec -T web node scripts/company-password-link.mjs --company "$company_name" --email "$email"
}
# `gtmworks install-owner --email <email>` (#2685, vault gtmworks decision 0179): the install's ownership (Update now, Backup,
# each Company's Engine dashboard) handed to another Administrator, from the server only. The script refuses a Person who
# is no Administrator of a Company here, and says who owns the install either way.
install_owner() {
  email=
  while [ $# -gt 0 ]; do
    case "$1" in
      --email) [ $# -ge 2 ] || install_owner_usage; email=$2; shift;;
      *) install_owner_usage;;
    esac
    shift
  done
  [ -n "$email" ] || install_owner_usage
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  # An owner written between a restore's safety backup and its replacement would be lost, or bring back an older one.
  if [ -f .install-restore ] && ! flock -n .install-restore true > /dev/null 2>&1; then
    echo 'A restore is running: wait for it to finish, then run this again.' >&2
    return 1
  fi
  compose exec -T web node scripts/install-owner.mjs --email "$email"
}
install_owner_usage() {
  echo 'Usage: gtmworks install-owner --email <email>  (hand the install to another Administrator)' >&2
  exit 1
}
# `gtmworks company limits <Company> [--memory <size>] [--cpus <number>] [--disk <size>]` (#396, #507): an existing
# Company's sandbox limits, kept in its Engine's file. Only that Company's sandbox is made again with them (its exit, its
# work folder and every other Company stay as they run), and its Engine reaches it before the command says so. A sandbox
# that does not start with the new memory or CPUs is started again with its earlier ones, which its file keeps. A new disk
# size stops the Company's Engine and sandbox while its work disk is resized, never below what the disk holds: a size
# that does not hold it is refused, and the disk is kept as it was.
company_limits() {
  company_name=${1:-} memory= cpus= disk=
  [ $# -gt 0 ] && shift
  while [ $# -gt 0 ]; do
    case "$1" in
      --memory) [ $# -ge 2 ] || company_usage; memory=$2; shift;;
      --cpus) [ $# -ge 2 ] || company_usage; cpus=$2; shift;;
      --disk) [ $# -ge 2 ] || company_usage; disk=$2; shift;;
      *) company_usage;;
    esac
    shift
  done
  test -n "$company_name" && { [ -n "$memory" ] || [ -n "$cpus" ] || [ -n "$disk" ]; } || company_usage
  check_limits "$memory" "$cpus" "$disk" || return 1
  if [ -f .install-restore ] && ! flock -n .install-restore true > /dev/null 2>&1; then
    echo 'A restore is running: wait for it to finish, then run this again.' >&2
    return 1
  fi
  company_engine "$company_name" || return 1
  slug=${host#gtmworks-engine-}
  test -f "$(engine_folder "$slug")/.env" || { echo "The Engine of $name has no folder on this install. Nothing was changed." >&2; return 1; }
  old_memory=$(sandbox_limit "$slug" MEMORY) old_cpus=$(sandbox_limit "$slug" CPUS) old_disk=$(sandbox_limit "$slug" DISK)
  write_limits "$slug" "${memory:-$old_memory}" "${cpus:-$old_cpus}" "${disk:-$old_disk}" || return 1
  if [ -n "$disk" ]; then
    resized=0
    work_disk_up "$slug" >&2 || resized=$?
    # What the disk holds, read now: starting the sandbox again below reads the disk again.
    held=$disk_used
    if [ "$resized" -ne 0 ]; then
      write_limits "$slug" "$old_memory" "$old_cpus" "$old_disk" || return 1
      # The disk is mounted as it was (work-disk mounts it again when it refuses), so the Company runs again on it.
      start_engine_again "$slug" >&2 && sandbox_restart "$slug" >&2 \
        || echo "Company \"$name\"'s Engine or work sandbox did not come back: run this command again, or the install command." >&2
      if [ "$resized" -eq 4 ]; then
        echo "The limits of Company \"$name\" were not changed: its work disk holds $held MiB, which does not fit in $disk. Its disk is kept as it was."
      else
        echo "The limits of Company \"$name\" were not changed: its work disk could not be resized." >&2
      fi
      return 1
    fi
    start_engine_again "$slug" >&2 || { echo "Company \"$name\"'s Engine did not start again after its work disk was resized: run the install command." >&2; return 1; }
  fi
  if ! sandbox_restart "$slug" >&2; then
    # The disk keeps its new size; only the memory and CPUs go back.
    write_limits "$slug" "$old_memory" "$old_cpus" "$(sandbox_limit "$slug" DISK)" || return 1
    # The earlier limits are said to run only when the sandbox started with them again and its Engine reaches it; a start
    # Docker made that the Engine cannot reach is no working sandbox either.
    if sandbox_restart "$slug" >&2; then
      echo "The limits of Company \"$name\" were not changed: its work sandbox did not start with them. It runs with its earlier limits."
    else
      echo "The limits of Company \"$name\" were not changed, and its work sandbox did not come back with its earlier limits either: it is stopped or its Engine cannot reach it. Run this command again, or the install command." >&2
    fi
    return 1
  fi
  docker inspect -f '{{.HostConfig.Memory}} {{.HostConfig.NanoCpus}} {{index .Config.Labels "gtmworks.disk"}}' "$(sandbox_container "$slug")" \
    | awk -v name="$name" '{ printf "Company \"%s\": its work sandbox now has %d MiB of memory, %g CPUs and a %s work disk.\n", name, $1/1048576, $2/1000000000, $3 }'
}
# One Company's sandbox made again from its Engine's file, alone: the keys are read first so it keeps accepting its
# Engine's key, and the Engine reaches it before this returns.
sandbox_restart() {
  sandbox_keys "$1" || return 1
  engine "$1" up -d --no-deps --wait --wait-timeout "${GTMWORKS_ENGINE_WAIT:-300}" sandbox || return 1
  sandbox_reachable "$1"
}
# Each Company's work sandbox and its state, from the host's Docker, which the web container does not hold, after the
# lines of the given report (scripts/company-list.mjs), whose Engine line names the sandbox's Company. Non-zero when one
# is not running.
sandbox_report() {
  printf '%s\n' "$1"
  found=0
  for name in $(engine_names); do
    container=$(sandbox_container "$name")
    line=$(printf '%s\n' "$1" | grep -F "Engine http://$(engine_project "$name"):8642" | head -n 1)
    company=$(printf '%s\n' "$line" | sed -n 's/.*Company "\([^"]*\)".*/\1/p')
    if ! listed=$(docker ps -aq --filter "name=^${container}$" 2> /dev/null); then
      state=unknown
    elif [ -z "$listed" ]; then
      state='not created'
    else
      running=$(docker inspect -f '{{.State.Running}}' "$container" 2> /dev/null || echo unknown)
      health=$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$container" 2> /dev/null || echo unknown)
      if [ "$running" != true ]; then state=stopped
      elif [ "$health" = healthy ]; then state=running
      else state="running, not healthy ($health)"; fi
    fi
    [ "$state" = running ] || found=1
    if [ -n "$company" ]; then
      echo "Sandbox $container: $state (Company \"$company\")"
    else
      echo "Sandbox $container: $state"
    fi
  done
  return "$found"
}
company() {
  case "${1:-}" in
    add) shift; company_add "$@";;
    limits) shift; company_limits "$@";;
    link) shift; company_link "$@";;
    password-link) shift; company_password_link "$@";;
    list)
      report_status=0
      report=$(compose exec -T web node scripts/company-list.mjs companies) || report_status=$?
      sandbox_report "$report" || true
      return "$report_status";;
    *) company_usage;;
  esac
}
# Each Company now runs on its own Engine (ADR 0018). An install the previous release made keeps every Company on the one
# Engine, and this release has no path from there: refuse the update before it changes anything, so the release that runs
# keeps serving untouched. The count comes from the install's running database, which an update needs anyway. Only an
# install the previous release made is counted, and it is the one with no .engines/first: every install of this release
# writes that folder, so an install made since has an Engine per Company and its Companies, however many, go on.
refuse_several_companies() {
  [ ! -f .engines/first/.env ] || return 0
  companies=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    'select count(*) from public.companies;' 2> /dev/null) || companies=
  case "$companies" in
    ''|*[!0-9]*)
      echo "The update reads this install's Companies from its database: start gtmworks (sh scripts/install.sh), then run this again." >&2
      return 1;;
    0|1) return 0;;
  esac
  echo "This install has $companies Companies on one Engine. Each Company now needs its own Engine, and this release has no path for an install with more than one Company. Nothing was changed: the release you run still serves." >&2
  return 1
}
# An install made before ADR 0016 kept every Agent of a Company on the Company's profile, and an older one kept them on
# the shared `default` profile. This release has no code that moves one to a profile of its own (#1058): refuse the update
# before it changes anything, so the release that runs keeps serving untouched. A current install has at most one Agent on
# a Company's profile, the keeper, and every other Agent on its own `ag-` profile, so a changed main Agent does not count.
# The count comes from the install's running database; an install too old for the profile column counts a Company with more
# than one Agent, which is the same shape. v0.3.0 is the newest release that still moves each Agent to its own profile,
# and v0.2.0 before it does too; an install already on one of them can finish the move by starting it.
refuse_agents_on_company_profile() {
  # The shape of the Agents table first: a fresh install has none yet (install-db.sql only sets roles), an install before
  # the Agent profile column has only hermes_connections.profile, and a current one has hermes_agents.profile. Each query
  # below then names only columns that exist, so an absent table or column is never resolved.
  shape=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    "/* agents shape */ select case when to_regclass('public.hermes_agents') is null then 'none'
      when exists(select 1 from information_schema.columns where table_schema='public' and table_name='hermes_agents' and column_name='profile') then 'new'
      else 'old' end;" 2> /dev/null) || shape=
  case "$shape" in
    none) agents=0;;
    new)
      agents=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
        "/* new profile agents */ select
          (select count(*) from (select company_id from public.hermes_agents a
            where a.profile='co-'||replace(a.company_id::text,'-','') group by company_id having count(*)>1) x)
          + (select count(*) from public.hermes_agents a
             where a.profile<>'co-'||replace(a.company_id::text,'-','') and a.profile !~ '^ag-[0-9a-f]{32}$');" 2> /dev/null) || agents=;;
    old)
      # Before the profile column an Agent's profile is its connection's: one Agent on the old shared `default` profile is
      # as unmigrated as a Company with several Agents on its own profile.
      agents=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
        "/* old profile agents */ select
          (select count(*) from (select a.company_id from public.hermes_agents a join public.hermes_connections h on h.id=a.connection_id
            where h.profile='co-'||replace(a.company_id::text,'-','') group by a.company_id having count(*)>1) x)
          + (select count(*) from public.hermes_agents a join public.hermes_connections h on h.id=a.connection_id
             where h.profile is null or (h.profile<>'co-'||replace(a.company_id::text,'-','') and h.profile !~ '^ag-[0-9a-f]{32}$'));" 2> /dev/null) || agents=;;
    *)
      agents=;;
  esac
  case "$agents" in
    ''|*[!0-9]*)
      echo "The update reads this install's Agents from its database: start gtmworks (sh scripts/install.sh), then run this again." >&2
      return 1;;
    0) return 0;;
  esac
  echo "This install still has an Agent on an old profile. Update to v0.3.0 first (or start v0.3.0 if you already run it) and let its worker finish the move, then run this again. No migration ran: the release you run still serves." >&2
  return 1
}
# #1096: the main Agent is the Agent on its Company's own profile. An update whose mark was moved puts it back in the
# first migration, which writes one Activity log line; a Company with no Agent on its own profile has nothing to put it
# back on, so the update is refused before it changes anything and names the Companies, as the old-profile guard above
# does (#1058). An install from before the profile column is that guard's (its Agents share a Company profile), so this
# reads only a current Agents table.
refuse_moved_main_agent() {
  shape=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    "/* agents shape */ select case when to_regclass('public.hermes_agents') is null then 'none'
      when exists(select 1 from information_schema.columns where table_schema='public' and table_name='hermes_agents' and column_name='profile') then 'new'
      else 'old' end;" 2> /dev/null) || shape=
  case "$shape" in
    none|old) return 0;;
    new) ;;
    *)
      echo "The update reads this install's Agents from its database: start gtmworks (sh scripts/install.sh), then run this again." >&2
      return 1;;
  esac
  moved=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    "/* moved main agents */ select count(*) from (select c.id from public.companies c
      where exists(select 1 from public.hermes_agents a where a.company_id=c.id and a.is_default
        and a.profile<>public.company_engine_profile(c.id))
       and not exists(select 1 from public.hermes_agents k where k.company_id=c.id and k.profile=public.company_engine_profile(c.id))) moved;" 2> /dev/null) || moved=
  case "$moved" in
    ''|*[!0-9]*)
      echo "The update reads this install's main Agents from its database: start gtmworks (sh scripts/install.sh), then run this again." >&2
      return 1;;
    0) return 0;;
  esac
  companies=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    "/* moved main companies */ select string_agg(c.name, ', ' order by c.name) from public.companies c
      where exists(select 1 from public.hermes_agents a where a.company_id=c.id and a.is_default
        and a.profile<>public.company_engine_profile(c.id))
       and not exists(select 1 from public.hermes_agents k where k.company_id=c.id and k.profile=public.company_engine_profile(c.id));" 2> /dev/null) || companies=
  echo "This install has a Company with no Agent on its own profile: $companies. The main Agent is the Company's own, so this release cannot put its mark back. No migration ran: the release you run still serves." >&2
  return 1
}
complete_env() {
  docker run --rm --env-file "$(env_without_store "$1")" -v "$PWD/lib:/code:ro" "$node_image" node /code/install-env.mjs missing > .install-lock/missing
  if [ -s .install-lock/missing ]; then
    if [ -n "$(tail -c 1 "$1")" ]; then echo >> "$1"; fi
    cat .install-lock/missing >> "$1"
  fi
  rm -f .install-lock/missing
}
# The settings file $1 as a helper's environment, which docker inspect shows: without the backup store's keys and password
# (#5818), which only the store's own helper reads, from a file.
env_without_store() {
  if grep -q '^GTMWORKS_BACKUP_STORE' "$1"; then
    grep -v '^GTMWORKS_BACKUP_STORE' "$1" > .install-lock/env
    printf '%s\n' .install-lock/env
  else printf '%s\n' "$1"; fi
}
# Add-ons (#1367, ADR 0045): containers of gtmworks's official catalogue (lib/addons.mjs) an Administrator installs from
# the Add-ons page. The web app only records the request; the updater on the host (scripts/get.sh) runs `addon <key>`,
# and every install, update and restore starts again each Add-on the install has. Their services are in compose's
# `addons` profile, so nothing starts one the install does not have.
addon_known() { [ "$1" = plan-board ]; }
# The version of an Add-on the install runs, as its database row records it; empty before its first install.
# Each value goes to psql as a variable, never into the statement's text.
addon_sql() {
  printf '%s\n' "$1" | compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -v "addon=$2" -v "version=${3:-}" \
    -v "pinned=${4:-}"
}
addon_version() { addon_sql "/* installed addons */ select coalesce(version,'') from public.install_addons where addon=:'addon';" "$1"; }
# The tag the compose file names for an Add-on's service, which a prebuilt image is loaded under (#1817).
addon_image_tag() { sed -n "/^  $1:\$/,/^  [a-z]/s/^    image: //p" docker-compose.install.yml | head -n 1; }
# An Add-on's image made ready and its container started: a source checkout builds it from its own folder, a release
# pulls the image it pins by digest (#1546). Its database role first gets the install's password for
# it, so the role of a database put back by a restore logs in too. Prints the version now running: X.Y.Z, followed for
# a main build by the build its image names, as 0.4.0 (main a1b2c3d) (PLAN_BOARD_BUILD, #3410).
addon_up() {
  addon_known "$1" || { echo "gtmworks's catalogue has no Add-on $1." >&2; return 1; }
  # The release files of a gtmworks from before #1546 carry no Add-on.
  if ! grep -q "^  $1:\$" docker-compose.install.yml; then echo "This release carries no $1 Add-on: update gtmworks first." >&2; return 1; fi
  if [ -n "$release_image" ]; then
    compose pull "$1" || return 1
  # Tests only (#1817): the install lane builds the Add-on on the host through scripts/docker-build.sh, so a cloud
  # session's CA reaches its npm step, and loads it under the compose tag. Nothing else has that image and builds as before.
  elif [ "${GTMWORKS_IMAGE_PREBUILT:-}" = true ] && docker image inspect "$(addon_image_tag "$1")" > /dev/null 2>&1; then
    echo "Using the prebuilt $1 image (GTMWORKS_IMAGE_PREBUILT=true); not building it."
  else compose build "$1" || return 1; fi
  password=$(sed -n 's/^PLAN_BOARD_DATABASE_PASSWORD=//p' .env.install)
  case "$password" in *[!0-9a-f]*|'') echo 'PLAN_BOARD_DATABASE_PASSWORD is missing from .env.install: run the install command again.' >&2; return 1;; esac
  # Through stdin, never a command line another user of the server could read.
  printf "alter role plan_board login password '%s';\n" "$password" \
    | compose exec -T db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -q || return 1
  compose up -d --no-deps --wait --wait-timeout 300 "$1" || return 1
  compose exec -T "$1" node -p "const v=require('./package.json').version, b=process.env.PLAN_BOARD_BUILD; b ? v + ' (' + b + ')' : v" < /dev/null
}
# The version line addon_up prints, the one public.install_addons.version holds (#3410).
addon_version_line() { printf '%s\n' "$1" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+( \(main [0-9a-f]{7}\))?$'; }
# Whether an Administrator's install or update of an Add-on waits or failed, for a Company that has it on: what the
# updater carries out (scripts/get.sh), and what a run of this script carries out or tries again too, as a source install
# has no updater and a failure says to run it again (#1367).
addon_waiting() {
  addon_sql "/* installed addons */ select 'waiting' from public.install_addons where addon=:'addon' and state in ('requested','failed')
    and exists (select 1 from public.company_addons where addon=:'addon' and turned_on);" "$1"
}
# An Add-on whose service this run's compose file does not have (#1672): a release that dropped it. Compose removes no
# container of a service its file lacks, so the container would keep running on the install network with its gate key
# and its database password, with nothing routing to it: it is removed, and nothing is written on its row. Its schema,
# its data and its row in public.install_addons stay, so a release that has it starts it again on the same boards. A
# release from before #1546 has no such code: the gtmworks command removes it when it puts such a release's files in place,
# and its updater when a person did (scripts/get.sh drop_gone_addons). Fails when this release has the service.
addon_gone() {
  # Only a whole compose file is judged: one that names the app and ends with its volumes, which follow every service.
  { grep -q '^  web:$' docker-compose.install.yml && grep -q '^volumes:$' docker-compose.install.yml; } || return 1
  ! grep -q "^  $1:\$" docker-compose.install.yml || return 1
  gone=$(docker ps -aq --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$1") \
    || { echo "Could not list the $1 Add-on's container, which this release does not run: remove it with docker rm -f." >&2; return 0; }
  [ -n "$gone" ] || return 0
  # shellcheck disable=SC2086 # one container ID per word
  if docker rm -f $gone > /dev/null; then
    echo "This release has no $1 Add-on: its container is removed; its schema, its data and its row are kept for a release that has it."
  else
    echo "Could not remove the $1 Add-on's container, which this release does not run: remove it with docker rm -f $gone" >&2
  fi
}
# After a backup, each Add-on the install has started again as it was: no build, pull or password, and nothing written on
# its row. One that does not start is said, and the backup's run says it failed.
addons_resume() {
  resumed=0
  for addon in plan-board; do
    [ -n "$(addon_version "$addon" 2> /dev/null)" ] || continue
    addon_gone "$addon" && continue
    compose up -d --no-deps --wait --wait-timeout 300 "$addon" \
      || { echo "The $addon Add-on did not start again after the backup: run sh scripts/install.sh." >&2; resumed=1; }
  done
  return "$resumed"
}
# Each Add-on the install has or an Administrator waits for, started from this run's files and its version recorded,
# after the app is up. An Add-on that does not start is said and marked failed on its row, and gtmworks itself keeps
# serving. Its row first names the image this run's files pin (pinned, #3474), and the outcome is written only while it
# still does: a later run that started another release's image keeps its own outcome.
addons_again() {
  for addon in plan-board; do
    addon_gone "$addon" && continue
    waiting=$(addon_waiting "$addon" 2> /dev/null || true)
    [ -n "$waiting" ] || [ -n "$(addon_version "$addon" 2> /dev/null)" ] || continue
    addon_pinned=$(addon_image_tag "$addon")
    # A row the pin could not be written on is written by its name alone, and takes the pin with its outcome, so a
    # failure is never lost to a predicate that names a pin the row never got.
    addon_scope="pinned is not distinct from nullif(:'pinned','')"
    addon_sql "/* installed addons */ update public.install_addons set pinned=nullif(:'pinned','') where addon=:'addon';" "$addon" '' "$addon_pinned" > /dev/null \
      || addon_scope=true
    # Its output whole, so a failure of addon_up is not lost in a pipe; its last line is the version that runs.
    if output=$(addon_up "$addon") && running=$(printf '%s\n' "$output" | tail -n 1) \
      && addon_version_line "$running"; then
      printf '%s\n' "$output" | sed '$d'
      if [ -n "$waiting" ]; then
        # Done while the row waits, failed, or is an updater's run this one took over by its pin (its outcome is then
        # dropped, so the row would stay working).
        addon_sql "/* installed addons */ update public.install_addons set version=:'version', pinned=nullif(:'pinned','') where addon=:'addon' and $addon_scope;
          update public.install_addons set state='done', changed_at=now() where addon=:'addon' and state in ('requested','working','failed')
            and $addon_scope;" "$addon" "$running" "$addon_pinned" > /dev/null || true
      else
        addon_sql "/* installed addons */ update public.install_addons set version=:'version', pinned=nullif(:'pinned','') where addon=:'addon' and $addon_scope;
          update public.install_addons set state='done', changed_at=now() where addon=:'addon' and state='working'
            and $addon_scope;" "$addon" "$running" "$addon_pinned" > /dev/null || true
      fi
      echo "The $addon Add-on runs, version $running."
    else
      printf '%s\n' "${output:-}" >&2
      addon_sql "/* installed addons */ update public.install_addons set state='failed', pinned=nullif(:'pinned',''), changed_at=now() where addon=:'addon' and $addon_scope;" \
        "$addon" '' "$addon_pinned" > /dev/null || true
      echo "The $addon Add-on did not start: gtmworks serves without it. Run the install command again." >&2
    fi
  done
}
# One helper container holding the data a backup copies or a restore writes: the database, its custom configuration and
# the stored files (through the running services' own volumes), and every Engine's data volume under /engines/<folder>
# (#386), so a restore puts each Engine's data back into the volume its own folder names. $1 is ro for a backup and rw
# for a restore, which makes each volume that is missing.
volumes() {
  mode=$1
  shift
  set -- "$@"
  for name in $(engine_names); do
    volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$(engine_folder "$name")/.env")
    test -n "$volume" || { echo "The Engine $name names no data volume: run sh scripts/install.sh." >&2; return 1; }
    if [ "$mode" = rw ]; then docker volume create "$volume" > /dev/null || return 1; fi
    set -- -v "$volume:/engines/$name:$mode" "$@"
    # Each Company's work folder (#399), under its Engine folder's name, beside its Engine's data: on its work disk (#507),
    # mounted first, so a backup copies what the disk holds and a restore writes within the Company's limit. A backup makes
    # nothing: a Company with no work disk yet, as on an install a release before #507 made (backed up before a drop,
    # #1295), has its previous work folder read as it is, or an empty folder that goes with the copy.
    if [ "$mode" = ro ] && [ ! -f "$(work_disk_folder "$name")/fs.img" ]; then
      if docker volume inspect "$(old_work_volume "$name")" > /dev/null 2>&1; then
        set -- -v "$(old_work_volume "$name"):/work/$name:ro" "$@"
      else
        set -- -v "/work/$name" "$@"
      fi
      continue
    fi
    # What it says goes beside the helper's output, never into it: save_since writes its archive there.
    work_disk_up "$name" >&2 || [ $? -eq 4 ] || return 1
    set -- -v "$(work_volume "$name"):/work/$name:$mode" "$@"
  done
  docker run --rm --volumes-from "$(compose ps -aq db)" --volumes-from "$(compose ps -aq storage)" \
    --tmpfs /engines --tmpfs /work "$@"
}
# The migrations this release carries, applied in one transaction and recorded in gtmworks_install.schema_migrations: an
# install and an update run it before the app starts, and a restore runs it on the database it just put back, so an
# archive from an earlier release never serves on a schema this release cannot read (#378, C3). It is the same block an
# update applies to a previous release's database, so that path already proves it.
#
# A migration whose name ends in _cutover is the second step of a change the release it replaces could not run against
# (ADR 0023): `apply_migrations` leaves it out, and `apply_migrations cutover` applies it alone, once this release's app
# answers and its worker runs. Every other migration keeps the database usable by the previous release, so a run that fails before
# the cutover leaves that release serving on a schema it was built for.
#
# An update runs while the release it replaces keeps serving, and a worker session there reads companies and then
# conversations: this transaction takes both tables in that order before any migration alters them (#981), so the update
# cannot wait for companies while the session waits for conversations. A fresh install has neither table yet, and the
# Supabase CLI runs the migrations without this transaction, so the lock is taken only where both tables exist.
#
# While the pages switch with people at work (#4495), nobody may wait on a migration for longer than a moment: only what this
# install has not applied is sent, a lock not had within 0.8 seconds is let go and asked for again, and a transaction that
# holds its locks for 1.8 seconds is ended by the database. One that cannot be applied so is the quiet hour's: the run ends
# with 85 (scripts/get.sh pages_code), and nothing was applied.
apply_migrations() {
  stage=${1:-}
  migration_attempts=5
  migration_attempt=1
  limits=
  : > .install-lock/migrated
  if [ -n "${GTMWORKS_PAGES_SWITCH:-}" ]; then
    compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c 'select name from gtmworks_install.schema_migrations;' < /dev/null > .install-lock/migrated || return 1
    limits="set local lock_timeout='800ms'; set local transaction_timeout='1800ms';"
    ls supabase/migrations/*.sql | sed 's#.*/##' | grep -v '\.verify\.sql$' | grep -Fvxq -f .install-lock/migrated || return 0
  fi
  while :; do
    if {
      printf '%s\n' 'select pg_advisory_xact_lock(237);' 'create schema if not exists gtmworks_install;' \
        'revoke all on schema gtmworks_install from public, anon, authenticated, service_role;' \
        'create table if not exists gtmworks_install.schema_migrations(name text primary key);' \
        'select not exists(select 1 from gtmworks_install.schema_migrations) as bootstrap \gset' \
        '\if :bootstrap' '\ir /bootstrap-grants.sql' '\endif' \
        "$limits" "select to_regclass('public.companies') is not null and to_regclass('public.conversations') is not null as both_tables \\gset" \
        '\if :both_tables' 'lock table public.companies, public.conversations in access exclusive mode;' '\endif'
      for file in supabase/migrations/*.sql; do
        case "$file" in *.verify.sql) continue;; esac
        case "$file" in
          *_cutover.sql) [ "$stage" = cutover ] || continue;;
          *) [ "$stage" != cutover ] || continue;;
        esac
        migration=${file##*/}
        ! grep -Fxq "$migration" .install-lock/migrated || continue
        printf '%s\n' "select exists(select 1 from gtmworks_install.schema_migrations where name='$migration') as applied \gset" \
          '\if :applied' '\else' "\echo Applying migration: $migration" "\ir /migrations/$migration" \
          "insert into gtmworks_install.schema_migrations values ('$migration');" '\endif'
      done
      printf "notify pgrst, 'reload schema';\n"
    } | compose exec -T db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 --single-transaction 2> .install-lock/migrations.log; then
      cat .install-lock/migrations.log >&2
      return 0
    else
      migration_status=$?
    fi
    cat .install-lock/migrations.log >&2
    # The app and the worker keep reading while an update migrates, and a query locking the tables a migration alters in
    # the other order deadlocks with it (#981). Postgres rolls the whole transaction back and names the deadlock, so the
    # same migrations run again, five attempts at most, as the first-run reset does for its own deadlocks (#326); any
    # other failure stops at once.
    if [ -n "$limits" ] && grep -Eq 'due to (lock|transaction) timeout' .install-lock/migrations.log; then
      [ "$migration_attempt" -lt "$migration_attempts" ] || { echo 'The migrations of this release need longer than people may wait while they work.' >&2; return 85; }
    elif [ "$migration_attempt" -ge "$migration_attempts" ] || ! grep -q 'ERROR:  deadlock detected' .install-lock/migrations.log; then
      return "$migration_status"
    fi
    migration_attempt=$((migration_attempt + 1))
    echo "The database rolled the migrations back$([ -n "$limits" ] || echo ' on a deadlock'): running them again (attempt $migration_attempt of $migration_attempts)." >&2
    sleep 1
  done
}
# The address of each Engine the Companies of the database $1 name, in order.
engine_addresses() {
  compose exec -T db psql -X -U postgres -d "$1" -At -v ON_ERROR_STOP=1 -c \
    'select e.address from public.company_engines e join public.companies c on c.engine_id=e.id order by e.address;' < /dev/null
}
# The Engines this install's Companies name, read while the database still runs (#378, C4): a restore needs every one of
# them, so the archive carries their folders in engines.list. The read must succeed: an empty list here would quietly
# leave the restore's check with nothing to require. An install from before the Engine records is refused before this.
backup_engines_list() {
  engine_addresses postgres > .install-lock/addresses || return 1
  sed -n 's#^http://gtmworks-engine-\([a-z0-9-]*\):8642$#\1#p' .install-lock/addresses | sort -u > .install-lock/engines.list || return 1
}
# The archive of the whole install in $1 (#3079, ADR 0057): it sets archive to its path, and a copy that fails leaves no
# archive. Nothing that serves stops for it, so a Member keeps reading their Conversations while it is made and the gateway
# never answers 502 for it. The data is copied twice into a staging volume, then compressed from there:
#
#   1. live, while everything runs: every file, with what it was just before its copy (backup_copy live);
#   2. held: the containers that write what is copied (the database first, then the stored files, then every Engine and
#      its work sandbox, backup_writers) are paused, so the copy reads one moment of the whole install, and only what
#      changed or appeared since the first copy is copied again (backup_copy held). They run again at once, as they were;
#   3. compressed from the staging volume and checked as a restore checks it, while everything serves (backup_compress).
#
# A pause is not a stop: a request that reaches a paused container waits for it and is answered, a Turn is held, not cut,
# and nothing starts again, so no Engine has to come up before work resumes. What step 2 copies is the moment the
# database froze, as a snapshot of its disk would be: Postgres replays its write-ahead log when it next starts, as after
# a power cut, and every Engine's SQLite does the same. Where Docker cannot pause a container (some rootless setups), the
# writers stop for step 2 instead, as every backup did before, and start again as they were before step 3.
#
# BusyBox tar applies the last -C to every entry, so keep all paths under one root. Every Company runs on its own Engine
# (ADR 0018), so every Engine's data volume goes in, one folder per Engine under engines/ (#386): each Company's Agents,
# profiles, rules, knowledge, skills, memory and history live in its own Engine's volume, and each Engine's key lives in
# .engines/ (#385), so a restore brings back an Engine that answers to the same key. An install that has not run this
# installer yet has no .engines/; its key is in .env.install. engines.list names the Engines the Companies name, so a
# restore can refuse an archive that would leave one of them out (#378, C4). Every Company's work folder goes in too,
# under work/ by its Engine folder's name (#399), without the tool caches an Agent's commands leave in it (`.cache`,
# `node_modules`, `__pycache__`): each one found under work/ is excluded by its own path, so a file of the same name
# anywhere else in the archive (an upload in Storage) is kept. Caches outside the work folder live on the sandbox's own
# disk, which nothing keeps. Each Engine's volume goes in without what the Engine rebuilds by itself (#1803, ADR 0048):
# its uv cache (`cache/`), the dependency environments its install committed with their records (`installs/`) and its
# isolated tool environments (`environments/`), whose venvs link into the Engine's image. A restore refuses an archive
# with a link member, so the symbolic links an Agent makes in a work folder, and any left in an Engine's volume, stay out
# too, and a file with several names goes in under each as a file of its own (backup_compress): a Git copy made on the
# same disk shares its files that way. The database's postmaster.pid stays out too: it names the process
# that ran, which a restored database must not take for one still running.
backup_archive() {
  mkdir -p "$1" .engines || return 1
  backup_begin || return 1
  backup_copy live || { echo 'The backup could not copy the install, so nothing was archived and nothing was held.' >&2; return 1; }
  backup_held_moment || return 1
  echo "The backup held the install for $held_for seconds, and everything it held was ready again $(( $(date +%s) - held_at )) seconds after it began. The archive is compressed while gtmworks serves."
  backup_compress || return 1
  backup_place "$1" || return 1
  backup_unstage
}
# Before the first copy of a backup, to an archive or to a store: what it holds is listed, and the staging volume is new.
backup_begin() {
  # Containers an earlier backup held and could not let run again yet are released first: a new pause record must never
  # replace one that still names a held container.
  backup_release || { echo 'A container an earlier backup held could not run again yet, so nothing was archived: run the install command again.' >&2; return 1; }
  backup_list || { echo 'Could not list the containers the backup holds, so nothing was archived.' >&2; return 1; }
  # A staging volume an earlier run left (a machine that stopped mid-copy) goes first, after the helpers that would keep it;
  # one that cannot go is never reused.
  helper_gone "$store_helper" && helper_gone "$backup_helper" || return 1
  docker volume rm -f "$backup_staging" > /dev/null \
    || { echo "Could not remove the staging volume an earlier backup left, so nothing was archived: remove it with docker volume rm $backup_staging" >&2; return 1; }
  docker volume create "$backup_staging" > /dev/null || { echo 'Could not make the backup staging volume, so nothing was archived.' >&2; return 1; }
  backup_staged=yes
}
# The held copy of a backup, to an archive or to a store: the writers are held, what changed since the live copy is copied,
# and they run again. held_at is the second it began, held_for how many seconds it took.
backup_held_moment() {
  copied=0
  held_at=$(date +%s)
  held=0
  backup_hold || held=$?
  if [ "$held" -eq 0 ]; then
    backup_copy held || copied=$?
    backup_let_go || return 1
  else
    backup_let_go || return 1
    [ "$held" -eq 1 ] || { echo 'So nothing was archived, and everything the backup held runs again.' >&2; return 1; }
    # The nightly backup stops nothing (#4493): an Agent may be working, and nobody chose this moment.
    if [ -n "${GTMWORKS_BACKUP_NEVER_STOPS:-}" ]; then
      echo 'Docker could not hold every container still (one is restarting, or this Docker cannot pause), and the nightly backup never stops an Agent, so nothing was archived. gtmworks backup takes one, and stops everything for a moment to do it.' >&2
      return 1
    fi
    # Docker could not pause one of them: everything stops for the held copy and starts again as it was, as every backup
    # did before #3079.
    echo 'Docker could not pause every container the backup holds, so gtmworks, every Engine and work sandbox stop for the second copy and start again as they were.'
    # Every container the stop path stops is listed once, with the state it is in: one listing per container, so none can
    # move from restarting to running between two listings, be stopped by name, and never be started again (#3168). A
    # listing that fails stops the backup before anything stops, so nothing stops without being recorded.
    stop_listed > .install-lock/backup-stopped \
      || { echo 'Could not list what runs, so nothing was archived.' >&2; return 1; }
    backup_stopped=yes
    cp .install-lock/backup-stopped .install-stopped || return 1
    engine_stop
    engines_stopped || return 1
    compose stop || { echo 'The services did not all stop for the backup; what was stopped starts again.' >&2; return 1; }
    backup_copy held || copied=$?
    started_again || return 1
  fi
  [ "$copied" -eq 0 ] || [ -z "${backup_part:-}" ] || { echo 'The backup could not copy what changed while it ran (the lines above say why), so there is no backup; everything it held runs again.' >&2; return 1; }
  [ "$copied" -eq 0 ] || { echo 'The backup could not copy the held install (the lines above say why; most often the disk is full: the copy needs about the size of the data free where Docker keeps its volumes), so nothing was archived; everything it held runs again.' >&2; return 1; }
  held_for=$(( $(date +%s) - held_at ))
  backup_ready || return 1
}
# The archive takes its name in $1 only once all of it is there: to a folder on another disk mv copies, and a copy a full
# disk cut off once stayed under a backup's name, listed by status as the newest backup and counted by the pruning.
backup_place() {
  # A power cut in the middle of that copy leaves a `.part` as large as a backup, which nothing lists. The install lock
  # keeps this install to one backup at a time; the hour untouched leaves another machine's copy into a shared folder.
  find "$1" -maxdepth 1 -name 'gtmworks-????????T??????Z-*.tgz.part' -mmin +60 -exec rm -f {} + || true
  archive="$1/gtmworks-$(date -u +%Y%m%dT%H%M%SZ)-$$.tgz"
  if mv .install-lock/backup.tgz "$archive.part" && mv "$archive.part" "$archive"; then return 0; fi
  rm -f "$archive.part"
  echo "The archive could not be put in $1 (the reason is above; most often that disk is full), so nothing was archived." >&2
  return 1
}
backup_let_go() {
  backup_release || { echo 'A container the backup held could not run again: run the install command again.' >&2; return 1; }
}
# The containers that write what a backup copies, running now, in the order the backup holds them: the database first, so
# nothing the copy holds can name what the database does not, then the stored files, then each Engine and its sandbox.
# backup_writers restarting lists those Docker is restarting instead.
# backup_list writes them, each with its health now, which backup_ready waits for again.
backup_list() {
  backup_writers > .install-lock/writers || return 1
  while read -r container; do
    [ -n "$container" ] || continue
    printf '%s %s\n' "$container" "$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$container" 2> /dev/null)"
  done < .install-lock/writers > .install-lock/health
}
backup_writers() {
  compose ps -q --status "${1:-running}" db || return 1
  compose ps -q --status "${1:-running}" storage || return 1
  for name in $(engine_names); do
    docker ps -q --filter "name=^$(engine_project "$name")$" --filter "status=${1:-running}" || return 1
    docker ps -q --filter "name=^$(sandbox_container "$name")$" --filter "status=${1:-running}" || return 1
  done
}
# Each writer paused, named in .install-paused before its pause: a run cut off while it holds them leaves that file, and
# the next run of the installer (the updater's minute tick runs one) lets them run again before anything else. The writers
# are listed again first, so one that started during the live copy is held too. Returns 1 when Docker would not hold one
# (the backup then stops the writers instead), and 2, having said why, when the backup must stop instead: that file
# could not be written (a pause nothing names would outlive a run cut off), or Docker could not tell whether a container
# it paused is held.
backup_hold() {
  # A writer Docker is restarting may run again during the held copy, and no pause holds it: the writers stop instead.
  restarting=$(backup_writers restarting) && [ -z "$restarting" ] || return 1
  backup_list || { echo 'Could not list the containers the backup holds again.' >&2; return 2; }
  true > .install-paused || { echo 'Could not write down the containers the backup holds.' >&2; return 2; }
  while read -r container; do
    [ -n "$container" ] || continue
    printf '%s\n' "$container" >> .install-paused || { echo 'Could not write down the containers the backup holds.' >&2; return 2; }
    docker pause "$container" > /dev/null 2>&1 || return 1
  done < .install-lock/writers
  # A container that went away between the list and its pause was not held, and its data may have moved: the writers
  # stop instead. One Docker cannot tell about stops the backup.
  while read -r container; do
    [ -n "$container" ] || continue
    paused=$(docker inspect -f '{{.State.Paused}}' "$container" 2> /dev/null) \
      || { echo "Docker could not tell whether the container $container is held." >&2; return 2; }
    [ "$paused" = true ] || return 1
  done < .install-lock/writers
}
# One copy into the staging volume, in a helper that mounts every volume the archive takes (volumes ro); with $1 `store`,
# one live read into the backup store instead, in the store's own helper (store_live). Tests only
# (#3079): GTMWORKS_BACKUP_SLOW_PREPARE, a number of seconds, holds the live copy that long after its record, so the
# install area reads a Conversation through a backup slower than a small install's. The live copy keeps, for each file, what it was just before the copy began (its device and inode, size, mode,
# owner, links, modification and change times) and the second the copy began; what did not reach the staging volume
# whole is dropped from that record. The held copy copies again every file whose record differs, that is new, or whose
# last change (ctime, which no program can set back) falls in or after the second before the live copy began, so a
# change made while the live copy read is never missed. What was removed meanwhile is not in the held copy's list, so the
# archive leaves it out. A copy of a held install must read every file it lists; the live one reads what it can.
#
# backup_left_out sets a helper's arguments to what is left out whole, as find reads it: the three folders at the root of
# each Engine volume, and each cache in a work folder. save_since leaves out the same.
backup_left_out='
      set -- \( -type d \( -path "engines/*/cache" -o -path "engines/*/installs" -o -path "engines/*/environments" \) ! -path "engines/*/*/*" \) \
        -o \( -path "work/*" -type d \( -name .cache -o -name node_modules -o -name __pycache__ \) \)'
backup_copy() {
  backup_pass=$1
  set -- -v "$PWD/.env.install:/.env.install:ro" -v "$PWD/.engines:/.engines:ro" \
    -v "$PWD/.install-lock/engines.list:/engines.list:ro" -v "$backup_staging:/staging" -e "BACKUP_PASS=$1" \
    -e "BACKUP_SLOW=${GTMWORKS_BACKUP_SLOW_PREPARE:-}" -e "BACKUP_SPARE=$backup_spare" -e "BACKUP_PART=${backup_part:-}"
  backup_script='
      cd /'"$backup_left_out"'
      # tar is given every entry by its own path, one a line: tar reads a pattern to leave out (`-X`) against the end of
      # every path. A name with a line break cannot be one line, so the backup stops and names it rather than lose it.
      roots="var/lib/postgresql/data etc/postgresql-custom var/lib/storage engines work"
      find $roots \( "$@" \) -prune -o -name "*
*" -print > /tmp/broken || [ "$BACKUP_PASS" != held ]
      if [ -s /tmp/broken ]; then
        echo "A file name holds a line break, so the backup cannot hold it: rename it, then back up again. $(head -c 300 /tmp/broken)" >&2
        exit 1
      fi
      [ "$BACKUP_PASS" = held ] || date +%s > /staging/began
      # Each walk is written whole before it is read. While everything runs a file can go away between its folder being
      # read and its own read (a database temporary file, an Engine journal): the live copy goes on with what it found,
      # since the held copy walks everything again and copies what the live one missed. The held copy walks a still
      # install, so a walk of it that fails stops the backup instead of leaving a part out.
      walked() { [ "$BACKUP_PASS" != held ]; }
      # A socket (the gateway.sock of an Engine) is the door of a running process, not data: tar copies none, and no restore needs
      # one, so it is no entry.
      {
        find var/lib/postgresql/data etc/postgresql-custom var/lib/storage .env.install .engines engines.list \
          ! -path var/lib/postgresql/data/postmaster.pid ! -type s || walked
        find engines work \( "$@" \) -prune -o ! -type l ! -type s -print || walked
      } > /tmp/entries
      # Each entry as it is: device and inode, size, mode, owner, links, modification and change times, then its name.
      record="%d:%i %s %f %u %g %h %Y %Z %n"
      [ "$BACKUP_PASS" = store ] || mkdir -p /staging/data
      if [ "$BACKUP_PASS" = store ]; then
        # The live part of a backup in the store: restic reads the whole install as it serves, only the files whose size,
        # times or inode are not those of the last live part, and sends only what the store does not hold. Every entry is
        # recorded first, as for an archive; the record keeps what the store then holds as recorded (store_live).
        #
        # Before the first byte it asks this server for the room the run may need: as much as was written in the last hour,
        # which is what may change while it runs, restic keeps its own lists (STORE_CACHE), and $BACKUP_SPARE stays free.
        tr "\n" "\0" < /tmp/entries | xargs -0 stat -c "$record" > /staging/recorded 2> /dev/null || true
        need=$(awk -v since="$(($(cat /staging/began) - 3600))" "\$7 >= since { bytes += \$2 + 4096 } END { printf \"%.0f\", bytes / 1048576 + 1 }" /staging/recorded)
        need=$((need + STORE_CACHE))
        free=$(df -Pm /staging | awk "NR == 2 { print \$4 }")
        case "$free" in ""|*[!0-9]*) ;; *) if [ "$free" -lt $((need + BACKUP_SPARE)) ]; then
          echo "Not enough free space in the folder Docker keeps its data in for the backup: what may change while it runs takes about $need MB there, and $free MB are free, of which $BACKUP_SPARE MB stay for gtmworks itself. Free space, then run this again." >&2
          exit 1
        fi;; esac
        [ -z "$BACKUP_SLOW" ] || sleep "$BACKUP_SLOW"
        # restic ends with 3 when a file went away before it was read: the held copy finds it gone.
        restic backup --host "live-$STORE_ID" --group-by host --tag "live:$STORE_NAME" --exclude /var/lib/postgresql/data/postmaster.pid \
          --exclude "/engines/*/cache" --exclude "/engines/*/installs" --exclude "/engines/*/environments" \
          --exclude "/work/**/.cache" --exclude "/work/**/node_modules" --exclude "/work/**/__pycache__" \
          /var/lib/postgresql/data /etc/postgresql-custom /var/lib/storage /engines /work /.env.install /.engines /engines.list || [ $? -eq 3 ]
        restic ls --json --no-lock --tag "live:$STORE_NAME" latest > /staging/live.json
      elif [ "$BACKUP_PASS" = live ]; then
        rm -f /staging/record
        # A file removed between the walk and its record or its copy is not recorded: the held copy finds it gone.
        tr "\n" "\0" < /tmp/entries | xargs -0 stat -c "$record" > /tmp/record 2> /dev/null || true
        # The copy is as large as the data. One that filled the disk would stop the database and every Engine from
        # writing while it stands, so a copy that would leave them less than $BACKUP_SPARE is not begun.
        need=$(awk "{ bytes += \$2 + 4096 } END { printf \"%.0f\", bytes / 1048576 + 1 }" /tmp/record)
        free=$(df -Pm /staging | awk "NR == 2 { print \$4 }")
        case "$free" in ""|*[!0-9]*) ;; *) if [ "$free" -lt $((need + BACKUP_SPARE)) ]; then
          echo "Not enough free space in the folder Docker keeps its data in for the backup: its copy takes about $need MB, and $free MB are free there, of which $BACKUP_SPARE MB stay for gtmworks itself. Free space, then run this again." >&2
          exit 1
        fi;; esac
        [ -z "$BACKUP_SLOW" ] || sleep "$BACKUP_SLOW"
        # Copied a thousand entries at a time, whatever each copy says: tar stops at a file that shrinks while it reads,
        # and only that part is lost. The record below keeps only what arrived whole.
        split -l 1000 /tmp/entries /tmp/part.
        for part in /tmp/part.*; do
          [ -f "$part" ] || continue
          { tar -cf - --no-recursion -T "$part" 2> /dev/null || true; } | tar -xpf - --numeric-owner -C /staging/data 2> /dev/null || true
        done
        # What reached the staging volume as it was recorded: the same kind, mode and owner, and for a file the same size
        # and modification time. Anything else is left out of the record, so the held copy copies it again.
        sed "s/^\([^ ]* \)\{8\}//" /tmp/record | tr "\n" "\0" \
          | (cd /staging/data && xargs -0 stat -c "%s %f %u %g %Y %n" 2> /dev/null) > /tmp/staged || true
        awk "function name_of(line, fields) { while (fields-- > 0) sub(/^[^ ]* /, \"\", line); return line }
          FILENAME == ARGV[1] { staged[name_of(\$0, 5)] = \$0; next }
          { name = name_of(\$0, 8)
            if (!(name in staged)) next
            split(staged[name], have, \" \")
            folder = \$3 ~ /^4...\$/
            if (have[2] != \$3 || have[3] != \$4 || have[4] != \$5) next
            if (!folder && (have[1] != \$2 || have[5] != \$7)) next
            print }" /tmp/staged /tmp/record > /staging/record
      else
        began=$(cat /staging/began 2> /dev/null || echo 0)
        [ -f /staging/record ] || : > /staging/record
        tr "\n" "\0" < /tmp/entries | xargs -0 stat -c "$record" > /tmp/now || exit 1
        # Copied again: what the record does not hold as it is now, and whatever last changed in or after the second
        # before the live copy began, since a change made in the same second as its record leaves the record the same.
        awk -v began="$began" "FILENAME == ARGV[1] { kept[\$0] = 1; next }
          !(\$0 in kept) || \$8 >= began - 1 { for (field = 0; field < 8; field++) sub(/^[^ ]* /, \"\"); print }" /staging/record /tmp/now > /tmp/changed
        # The held part of a backup in a store (#5818) is a tree of its own: the folders above each entry go with it, with
        # their owners and modes, and so do the settings and keys, which its check reads there. It is all this server
        # keeps of the backup, so it is asked for by its size now, before the first byte of it.
        if [ -n "$BACKUP_PART" ]; then
          awk "FILENAME == ARGV[1] { want[\$0] = 1; while (sub(/\/[^\/]*\$/, \"\")) want[\$0] = 1; next }
            \$0 in want || /^([.]env[.]install|engines[.]list|[.]engines(\/.*)?)\$/" /tmp/changed /tmp/entries > /tmp/part
          mv /tmp/part /tmp/changed
          need=$(tr "\n" "\0" < /tmp/changed | xargs -0 stat -c %s | awk "{ bytes += \$1 + 4096 } END { printf \"%.0f\", bytes / 1048576 + 1 }")
          free=$(df -Pm /staging | awk "NR == 2 { print \$4 }")
          case "$free" in ""|*[!0-9]*) ;; *) if [ "$free" -lt $((need + BACKUP_SPARE)) ]; then
            echo "Not enough free space in the folder Docker keeps its data in for what changed while the backup ran: that takes about $need MB, and $free MB are free there, of which $BACKUP_SPARE MB stay for gtmworks itself. Free space, then run this again." >&2
            exit 1
          fi;; esac
        fi
        # An entry that changed kind (a file that became a folder, or one that went the other way) is removed first.
        while IFS= read -r entry; do
          if [ -d "$entry" ]; then
            [ ! -e "/staging/data/$entry" ] || [ -d "/staging/data/$entry" ] || rm -f "/staging/data/$entry"
          elif [ -d "/staging/data/$entry" ]; then
            rm -rf "/staging/data/$entry"
          fi
        done < /tmp/changed
        # Both sides must succeed: what reads the held install, and what writes the staging volume.
        rm -f /tmp/unread
        { tar -cf - --no-recursion -T /tmp/changed || : > /tmp/unread; } | tar -xpf - --numeric-owner -C /staging/data
        [ ! -e /tmp/unread ]
        cp /tmp/entries /staging/entries
        echo "The held copy copied $(wc -l < /tmp/changed | tr -d " ") of $(wc -l < /tmp/entries | tr -d " ") entries again."
      fi
    '
  if [ "$backup_pass" = store ]; then store_step 'volumes ro' "$backup_script" -e "STORE_NAME=$store_name" "$@"; return; fi
  volumes ro "$@" "$alpine_image" sh -ec "$backup_script" > .install-lock/copy.log 2>&1 || { cat .install-lock/copy.log >&2; return 1; }
  cat .install-lock/copy.log
}
# Every container the backup held runs, and is healthy again where it was healthy before the backup: a paused container
# keeps its state, but a health check that met the pause may have failed and is waited out. One that was not healthy
# before (an Engine that keeps failing its check) is named and not waited for, so it never fails a backup it did not
# cause (#3079). The time this takes is part of what the backup reports, so an install owner reads when every Engine
# answers again, not only when the app does.
backup_ready() {
  seconds=${GTMWORKS_ENGINE_WAIT:-300}
  while read -r container before; do
    [ -n "$container" ] || continue
    if [ "$before" = healthy ]; then wanted='true false healthy'; else
      wanted='true false'
      echo "The container $container was ${before:-of unknown health} before the backup held it, so the backup does not wait for its health."
    fi
    until state=$(docker inspect -f '{{.State.Running}} {{.State.Paused}} {{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$container" 2> /dev/null) \
      && case "$state" in "$wanted"|"$wanted "*) true;; *) false;; esac; do
      [ "$seconds" -gt 0 ] || { echo "The container $container was not ready again after the backup: run the install command again." >&2; return 1; }
      seconds=$((seconds-1))
      sleep 1
    done
  done < .install-lock/health
}
# The archive, compressed from the staging volume with the held copy's list, while everything serves. Tests only
# (#3079): GTMWORKS_BACKUP_SLOW_COMPRESS, a number of seconds, holds the compression that long before it starts.
#
# How large it becomes is known only as it is written, so it is written up to what the disk of the install's folder can
# give, and never into the last $backup_spare MB: gtmworks serves meanwhile, often from that same disk. The helper keeps no
# log: Docker would write all it prints there too, as text, over four times the archive's size on the disk of its volumes.
backup_helper=gtmworks-install-backup-archive
backup_compress() {
  bc_free=$(df -Pm .install-lock 2> /dev/null | awk 'NR == 2 { print $4 }')
  case "$bc_free" in ''|*[!0-9]*) bc_room=9000000;; *) bc_room=$((bc_free - backup_spare)); [ "$bc_room" -gt 0 ] || bc_room=1;; esac
  rm -f .install-lock/uncompressed
  helper_gone "$backup_helper" || return 1
  { docker run --rm --name "$backup_helper" --log-driver none -v "$backup_staging:/staging" -e "BACKUP_SLOW=${GTMWORKS_BACKUP_SLOW_COMPRESS:-}" "$alpine_image" sh -ec '
    [ -z "$BACKUP_SLOW" ] || sleep "$BACKUP_SLOW"
    cd /staging/data
    # tar writes the second name of a file as a link to the first, and a restore refuses every link. So each name of a
    # file with several becomes a file of its own here, where nothing is held any more: all the second names at once, then
    # the third ones, as no tar then meets a file twice. The live copy counted the room for them (need).
    find . -type f -links +1 -exec stat -c "%d:%i %n" {} + | sort \
      | awk "{ again = ++seen[\$1]; sub(/^[0-9]+:[0-9]+ /, \"\"); if (again > 1) print > (\"/tmp/again.\" again) }"
    for names in /tmp/again.*; do
      [ -f "$names" ] || continue
      rm -f /tmp/unread
      { tar -cf - --no-recursion -T "$names" || : > /tmp/unread; } | tar -xpf - --numeric-owner -C /staging/data
      [ ! -e /tmp/unread ]
    done
    tar -czf - --no-recursion -T /staging/entries
  ' || : > .install-lock/uncompressed; } | head -c "$((bc_room * 1048576))" > .install-lock/backup.tgz || : > .install-lock/uncompressed
  if [ "$(wc -c < .install-lock/backup.tgz)" -ge "$((bc_room * 1048576))" ]; then
    # It goes on reading the staging volume otherwise, which then could not be removed.
    helper_gone "$backup_helper" || true
    echo "Not enough free space in $PWD for the backup: its archive needs more than the $bc_room MB it may take there, as $backup_spare MB stay for gtmworks itself. Free space, then run this again. Nothing was archived." >&2
    return 1
  fi
  [ ! -e .install-lock/uncompressed ] || { echo 'The backup could not compress the archive (is the disk full?), so nothing was archived.' >&2; return 1; }
}
# An archive that failed its check, under a name no restore and no pruning of backups/ takes for a backup
# (gtmworks-*.tgz). The newest alone is kept, for whoever looks at why: each is as large as a backup, and a nightly one
# that fails for the same reason every night would fill the disk. Only a name gtmworks itself gave is ever removed.
set_aside_failed() {
  for failed_before in "${1%/*}"/gtmworks-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z-[0-9]*.tgz.failed-check; do
    case "${failed_before##*Z-}" in *[!0-9]*.tgz.failed-check) continue;; esac
    [ ! -f "$failed_before" ] || rm -f -- "$failed_before" || true
  done
  mv "$1" "$1.failed-check" || true
}
# The backup store (#5818, ADR 0116): an S3-compatible bucket, or a folder on another disk, that `gtmworks backup-store`
# names in .env.install (GTMWORKS_BACKUP_STORE, with _KEY and _SECRET for a bucket, and _PASSWORD). restic, from its own
# published image, keeps every backup there encrypted with that password and sends only what the store does not hold.
#
# A backup is two parts of one name. The live part is the whole install, read straight into the store while everything
# serves. The held part is what changed until the install was held, with the list of what was there: it is copied to this
# server's disk while the install is held (backup_copy held) and sent once everything runs again, so nothing held ever
# waits for the network. Together they are the held moment. The name counts as a backup once both were checked, by a tag
# on the held part (`good`); a run cut off anywhere before leaves nothing that is listed.
#
# The store's keys and password reach restic from a mounted file alone: never in an argument, a log or the settings of a
# container, which docker inspect shows.
store_helper=gtmworks-install-backup-store
# The newest backup the store holds, and when it was finished: what gtmworks status, the updater and a failed run name.
store_record=.gtmworks-store-backup
# How many good nightly backups went to this store: get.sh counts them, and removes the archives on this server at seven (#5819).
store_nights=.gtmworks-store-nights
# The backups of the store a good one never pushes out, whatever the rule keeps (#5819): the one a restore is bringing back
# (scripts/get.sh names it, and .gtmworks-restoring until it is done), the last update's way back, and the one an update that waits will use.
store_needed() {
  { printf '%s\n' "${GTMWORKS_BACKUP_NEEDED:-}"; sed -n 1p .gtmworks-restoring; sed -n 1p .gtmworks-update-backup; sed -n 1p .gtmworks-way-back; sed -n 2p .gtmworks-deferred-backup; } 2> /dev/null \
    | grep -Ex 'gtmworks-[0-9]{8}T[0-9]{6}Z-[0-9]+' | sort -u || true
}
# restic keeps the store's lists and folders at hand while a backup runs, in the staging volume, so they go with it. The
# megabytes they may take; past them they are read from the store again.
store_cache=256
# The seconds a store has to answer before anything begins, and for each step of its trial. Tests only: GTMWORKS_BACKUP_STORE_WAIT names another number.
store_wait=${GTMWORKS_BACKUP_STORE_WAIT:-45}
store_file=.env.install
# This install's own name in a store: on its locks and on its parts of a backup, so it never takes another server's for its
# own, even one brought back from the same backup. It is made once and stays in the install folder, in no backup.
store_id_file=.gtmworks-backup-store-id
store_id() { [ -s "$store_id_file" ] || new_engine_key | cut -c1-16 > "$store_id_file"; cat "$store_id_file"; }
store_setting() { sed -n "s/^GTMWORKS_BACKUP_STORE$1=//p" "$store_file" 2> /dev/null | tail -n 1; }
# What each of the store's helpers begins with. A store that does not answer, or refuses the keys, has restic try again for
# a quarter of an hour, so what asks it first has a limit of its own.
store_open='
  umask 077
  setting() { sed -n "s/^GTMWORKS_BACKUP_STORE$1=//p" /store.env | tail -n 1; }
  RESTIC_REPOSITORY=s3:$(setting "") RESTIC_PASSWORD=$(setting _PASSWORD) AWS_ACCESS_KEY_ID=$(setting _KEY) AWS_SECRET_ACCESS_KEY=$(setting _SECRET)
  [ ! -d /store ] || RESTIC_REPOSITORY=/store
  RESTIC_CACHE_DIR=/tmp/cache
  if [ -d /staging ]; then
    RESTIC_CACHE_DIR=/staging/cache
    [ "$(du -sm "$RESTIC_CACHE_DIR" 2> /dev/null | cut -f1)" -le "${STORE_CACHE:-0}" ] 2> /dev/null || rm -rf "$RESTIC_CACHE_DIR"
  fi
  export RESTIC_REPOSITORY RESTIC_PASSWORD AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY RESTIC_CACHE_DIR
  answers() { timeout "$STORE_WAIT" restic cat config --no-lock > /dev/null; }
'
# One helper with the store open: $1 is what runs it (`docker run --rm`, or `volumes ro` to read the install), $2 its script,
# the rest more arguments for Docker. It uses the server's own network, so an address the server reaches is one it reaches.
store_run() {
  sr_run=$1 sr_script=$2
  shift 2
  store_used=yes
  sr_folder=$(store_setting '')
  case "$sr_folder" in
    '') echo 'This install names no backup store: gtmworks backup-store names one.' >&2; return 1;;
    # A bind of a folder that is not there fails here, and Docker makes none in its place.
    /*) [ -d "$sr_folder" ] || { echo "The folder $sr_folder is not there: is its disk mounted?" >&2; return 1; }
      set -- --mount "type=bind,source=$sr_folder,target=/store" "$@";;
  esac
  sr_id=$(store_id) && [ -n "$sr_id" ] || { echo "Could not write $PWD/$store_id_file (the reason is above)." >&2; return 1; }
  # One an earlier run left when it was cut off reads and sends no more.
  helper_gone "$store_helper" || return 1
  $sr_run --name "$store_helper" --network host --hostname "gtmworks-$sr_id" -e "STORE_ID=$sr_id" -v "$PWD/$store_file:/store.env:ro" -e "STORE_CACHE=$store_cache" -e "STORE_WAIT=$store_wait" "$@" \
    --entrypoint sh "$restic_image" -ec "$store_open$sr_script"
}
# What went wrong, in words of its own, from what restic wrote in $1, which follows them.
store_says() {
  if grep -q 'wrong password or no key found' "$1"; then echo 'The backup store does not open with this password.'
  elif grep -Eqi 'access key id|InvalidAccessKeyId|signature|access ?denied|forbidden|permission denied' "$1"; then echo 'The backup store refused the keys: they are wrong, or may not read, write and remove there.'
  elif grep -Eqi 'no space left|quota|storage ?full|insufficient ?storage|free (drive|disk|space)|507 ' "$1"; then echo 'The backup store is full.'
  elif grep -Eqi 'repository does not exist|bucket does not exist|NoSuchBucket' "$1"; then echo "There is no backup store of gtmworks at $(store_setting '')."
  elif grep -q 'already locked' "$1"; then echo 'Another server is at work in this backup store: give each server a store of its own.'
  elif grep -Eqi 'dial tcp|no such host|connection re(fused|set)|timeout|timed out|unreachable|x509|tls:|returned error, retrying|unexpected EOF|input/output error' "$1"; then echo "The backup store at $(store_setting '') does not answer."
  elif grep -Eqi 'ciphertext verification|invalid data returned|does not match|damaged|not found in index|pack .*(missing|not exist)|repository contains errors|hash mismatch|errors were found' "$1"; then echo 'Data in the backup store is damaged or gone.'
  fi >&2
  grep -v '^ *$' "$1" | tail -n 6 >&2
}
# One step of the store: store_run, with all it writes in a log of its own that is told only when it fails.
store_step() { store_run "$@" > .install-lock/store.log 2>&1 || { store_says .install-lock/store.log; return 1; }; }
store_code() { docker run --rm -i --network none -v "$PWD/lib:/code:ro" "$@"; }
# Every snapshot of the store, as restic lists them, in .install-lock/snapshots.json.
store_snapshots() {
  store_run 'docker run --rm' 'answers; restic snapshots --json --no-lock' > .install-lock/snapshots.json 2> .install-lock/store.log \
    || { store_says .install-lock/store.log; return 1; }
}
# What the store holds, asked of lib/backup-store.mjs over that list.
store_list() { store_code "$node_image" node /code/backup-store.mjs "$@" < .install-lock/snapshots.json; }
# Both parts of the backup $1 read back from the store for the one check of a backup (check_read): their lists of entries,
# and of the held part the list of the held moment, the settings and every Engine's key.
store_read() {
  store_step 'docker run --rm' '
    rm -rf /staging/read
    restic ls --json --no-lock --tag "live:$STORE_NAME" latest > /staging/live.json
    restic ls --json --no-lock --tag "held:$STORE_NAME" latest > /staging/held.json
    restic restore --no-lock --tag "held:$STORE_NAME" latest --target /staging/read --include /entries --include /data/.env.install \
      --include /data/engines.list --include "/data/.engines/*/.env"
  ' -v "$backup_staging:/staging" -e "STORE_NAME=$1" || return 1
  rm -rf "$checked" && mkdir "$checked" || return 1
  store_code -v "$backup_staging:/staging:ro" -v "$PWD/$checked:/checked" "$node_image" node /code/backup-store.mjs read || return 1
  check_read
}
# The live part of a backup, and the record of what it holds as it was before it was read: an entry the store does not hold
# so is dropped from it, and the held copy takes that one. What came or went meanwhile, a link for one, is in no list of the
# held moment, so it is no part of the backup.
store_live() {
  backup_copy store || return 1
  store_sent
  store_code -v "$backup_staging:/staging" "$node_image" node /code/backup-store.mjs record
}
# restic's own summary of the part it just stored.
store_sent() { grep -E '^(Files|Added to the repository|processed)' .install-lock/store.log || true; }
# A backup into the store: it sets store_name. Everything the archive's backup does before and around the hold is the same.
store_backup() {
  store_name=gtmworks-$(date -u +%Y%m%dT%H%M%SZ)-$$
  mkdir -p .engines || return 1
  backup_begin || return 1
  # A run that was cut off leaves its lock, and data the store holds and no list names: the lock goes, unless it is
  # another server's and fresh, and that data is listed again, so it is not sent twice.
  store_step 'docker run --rm' '
    answers
    others=
    for lock in $(restic list locks --no-lock); do
      restic cat lock "$lock" --no-lock | grep -q "\"hostname\": *\"$(hostname)\"" || others=yes
    done
    if [ -n "$others" ]; then restic unlock; else restic unlock --remove-all; fi
    restic repair index
  ' -v "$backup_staging:/staging" || return 1
  echo 'The live part: the whole install, read into the store while gtmworks serves.'
  store_live || return 1
  backup_part=yes
  backup_held_moment || return 1
  echo "The backup held the install for $held_for seconds, and everything it held was ready again $(( $(date +%s) - held_at )) seconds after it began. What changed meanwhile goes to the store while gtmworks serves."
  store_step 'docker run --rm' '
    cd /staging
    restic backup --host "held-$STORE_ID" --group-by host --tag "held:$STORE_NAME" --time "$STORE_MOMENT" data entries
  ' -v "$backup_staging:/staging" -e "STORE_NAME=$store_name" -e "STORE_MOMENT=$(date -u -d "@$held_at" '+%Y-%m-%d %H:%M:%S')" || return 1
  store_sent
  store_read "$store_name" || return 1
  # The store's structure, and a seventh of its data read back, another seventh each night.
  store_step 'docker run --rm' 'restic check --with-cache --read-data-subset="$STORE_SEVENTH/7"' \
    -v "$backup_staging:/staging" -e "STORE_SEVENTH=$(( $(date +%s) / 86400 % 7 + 1 ))" || return 1
  store_step 'docker run --rm' 'restic tag --tag "held:$STORE_NAME" --add good --add "size:$STORE_SIZE" --add "release:$STORE_RELEASE"' \
    -v "$backup_staging:/staging" -e "STORE_NAME=$store_name" -e "STORE_SIZE=$(cat "$checked/size")" -e "STORE_RELEASE=$(cat .install-release 2> /dev/null || printf '%s' "$previous_release_image")" || return 1
  rm -rf "$checked"
  printf '%s %s\n' "$store_name" "$(date +%s)" > "$store_record" || return 1
  echo 'The backup passed its check.'
  # Only now, after a good one: 7 daily, 4 weekly and 3 monthly backups stay (lib/backup-store.mjs). What cannot go is
  # asked about again the next time, and this backup is good without it.
  # shellcheck disable=SC2046 # one name per word
  if store_snapshots && store_gone=$(store_list let-go "$(store_id)" $(store_needed)); then
    [ -z "$store_gone" ] || store_step 'docker run --rm' 'restic forget $STORE_GONE; restic prune' -v "$backup_staging:/staging" -e "STORE_GONE=$store_gone"
  else false; fi || echo 'The older backups the store no longer keeps could not be removed (see above): the next backup tries again.' >&2
  backup_unstage
}
# The backup $1 of the store checked as a restore checks an archive, from both its parts, with the staging volume for what
# follows: one that cannot be restored is refused before it is downloaded, and before anything changes. It sets sf_size.
store_checked() {
  store_snapshots || return 1
  sf_size=$(store_list has "$1") || return 1
  case "$sf_size" in
    none) echo "The backup store holds no backup named $1: gtmworks backups lists what it holds." >&2; return 1;;
    part) echo "The backup $1 is not whole: a part of it is missing from the store." >&2; return 1;;
  esac
  helper_gone "$store_helper" && helper_gone "$backup_helper" || return 1
  docker volume rm -f "$backup_staging" > /dev/null && docker volume create "$backup_staging" > /dev/null || { echo 'Could not make the staging volume for the backup.' >&2; return 1; }
  backup_staged=yes
  store_read "$1"
}
# The backup $1 of the store, put on this server as the archive $2, which a restore then puts back as it does any other.
store_fetch() {
  store_checked "$1" || return 1
  echo "Downloading the backup $1 from the store: about $((sf_size / 1048576 + 1)) MB of data."
  store_step 'docker run --rm' '
    need=$((STORE_SIZE / 1048576 + STORE_CACHE + 1))
    free=$(df -Pm /staging | awk "NR == 2 { print \$4 }")
    case "$free" in ""|*[!0-9]*) ;; *) if [ "$free" -lt $((need + BACKUP_SPARE)) ]; then
      echo "Not enough free space in the folder Docker keeps its data in for the backup: it takes about $need MB, and $free MB are free there, of which $BACKUP_SPARE MB stay for gtmworks itself. Free space, then run this again." >&2
      exit 1
    fi;; esac
    restic restore --no-lock --tag "live:$STORE_NAME" latest --target /staging/data
    # A link that came and went while the live part was read is no part of the backup, and nothing is written through one.
    find /staging/data -type l -exec rm -f {} +
    restic restore --no-lock --tag "held:$STORE_NAME" latest --target /staging/held
    cd /staging/held/data
    find . -mindepth 1 | sed "s#^\./##" > /tmp/held
    # An entry that changed kind meanwhile is removed first, as in the held copy.
    while IFS= read -r entry; do
      if [ -d "$entry" ]; then [ ! -e "/staging/data/$entry" ] || [ -d "/staging/data/$entry" ] || rm -f "/staging/data/$entry"
      elif [ -d "/staging/data/$entry" ]; then rm -rf "/staging/data/$entry"; fi
    done < /tmp/held
    { tar -cf - --no-recursion -T /tmp/held || : > /tmp/unread; } | tar -xpf - --numeric-owner -C /staging/data
    [ ! -e /tmp/unread ]
    mv /staging/held/entries /staging/entries
    rm -rf /staging/held
  ' -v "$backup_staging:/staging" -e "STORE_NAME=$1" -e "STORE_SIZE=$sf_size" -e "BACKUP_SPARE=$backup_spare" || return 1
  backup_compress || return 1
  mkdir -p "${2%/*}" && mv .install-lock/backup.tgz "$2.part" && mv "$2.part" "$2" || { rm -f "$2.part"; echo "The backup could not be put in $2 (the reason is above)." >&2; return 1; }
  backup_unstage
}
# The data of the backup $1 of the store, checked already, over what is here (#5819): what the backup does not name goes,
# and restic writes only the files that differ, each compared by its content. What is as it was is not downloaded. The
# held part is written last, as it is the later one. Cut off anywhere, the same run again goes on from there.
store_in_place() {
  echo "Bringing back from the store what differs from the backup $1."
  compose create db storage > .install-lock/create.log 2>&1 || { cat .install-lock/create.log >&2; return 1; }
  volumes rw -v "$PWD/lib:/code:ro" -v "$PWD/$checked:/checked:ro" -v "$backup_staging:/staging" "$node_image" node /code/backup-store.mjs clear || return 1
  store_step 'volumes rw' '
    restic restore --no-lock --tag "live:$STORE_NAME" latest --target / --exclude-file /staging/left-out
    restic restore --no-lock --tag "held:$STORE_NAME" latest:/data --target / --exclude /.env.install --exclude /engines.list --exclude /.engines
  ' -v "$backup_staging:/staging" -e "STORE_NAME=$1" || return 1
  volumes rw -v "$PWD/lib:/code:ro" -v "$PWD/$checked:/checked:ro" "$node_image" node /code/backup-store.mjs whole || return 1
  # restic counts a file it wrote at its whole size, and one that was as it is in the backup as skipped.
  sed -n 's/^Summary: //p' .install-lock/store.log | awk '{ print (NR == 1 ? "The live part: " : "What changed while it was read: ") $0 }'
}
# One answer, from a person or, a line each, from what is piped in: $1 is the question, $2 is `hidden` for a secret.
ask() {
  answer=
  if [ -t 0 ]; then
    printf '%s ' "$1" >&2
    [ -z "${2:-}" ] || { echo_off=yes; stty -echo; }
  fi
  IFS= read -r answer || true
  [ -z "${echo_off:-}" ] || { stty echo; echo_off=; echo >&2; }
}
# The lines of the store in .env.install replaced by those of the file $1, or taken out with none.
store_save() {
  { grep -v '^GTMWORKS_BACKUP_STORE' .env.install; [ -z "${1:-}" ] || cat "$1"; } > .install-lock/env.new && chmod 600 .install-lock/env.new \
    && mv .install-lock/env.new .env.install || { echo 'Could not write .env.install: nothing was changed.' >&2; return 1; }
  rm -f "$store_record" "$store_nights"
}
# The questions of `gtmworks backup-store`, and the store tried before anything of it is saved.
store_name_one() {
  before=$(store_setting '')
  ask 'The address of the store: https://<server>/<bucket>, or a folder on another disk:'
  address=${answer#s3:}; address=${address%/}
  key= secret=
  case "$address" in
    http://*|https://*)
      # Written into a file of settings, so only what an address and a key are made of.
      printf '%s\n' "$address" | grep -Eqx 'https?://[A-Za-z0-9.-]+(:[0-9]+)?(/[A-Za-z0-9._-]+)+' || { echo 'The address of a bucket is its server and its name, such as https://s3.example.com/my-backups.' >&2; return 1; }
      ask 'The access key ID:'; key=$answer
      ask 'The secret access key (not shown):' hidden; secret=$answer
      { printf '%s\n' "$key" | grep -Eqx '[A-Za-z0-9/+=._~-]+' && printf '%s\n' "$secret" | grep -Eqx '[A-Za-z0-9/+=._~-]+'; } || { echo 'A bucket needs both keys, of letters, digits and / + = . _ ~ - alone.' >&2; return 1; };;
    /*)
      printf '%s\n' "$address" | grep -Eqx '(/[A-Za-z0-9._-]+)+' || { echo 'The path of the folder may hold letters, digits, dots, dashes and underscores alone.' >&2; return 1; }
      [ -d "$address" ] || { echo "There is no folder $address on this server: is its disk mounted?" >&2; return 1; }
      address=$(readlink -f "$address")
      case "$address/" in "$(pwd -P)"/*) echo "The folder is inside the install, which the store is meant to outlive: name one on another disk." >&2; return 1;; esac;;
    *) echo 'A store is a bucket (https://<server>/<bucket>) or the whole path of a folder.' >&2; return 1;;
  esac
  ask 'The password of the store, if gtmworks already keeps backups there; empty for a new one (not shown):' hidden
  password=$answer
  [ -n "$password" ] || [ "$address" != "$before" ] || password=$(store_setting _PASSWORD)
  [ -z "$password" ] || printf '%s\n' "$password" | grep -Eqx '[A-Za-z0-9/+=._~-]+' || { echo 'The backup store does not open with this password.' >&2; return 1; }
  made=
  [ -n "$password" ] || { made=yes; password=$(new_engine_key); }
  store_file=.install-lock/store.env
  printf '%s\n' "GTMWORKS_BACKUP_STORE=$address" "GTMWORKS_BACKUP_STORE_KEY=$key" "GTMWORKS_BACKUP_STORE_SECRET=$secret" "GTMWORKS_BACKUP_STORE_PASSWORD=$password" > "$store_file"
  echo "Trying the store at $address..."
  if [ -n "$made" ]; then
    # A folder that holds something is a store, or somebody else's.
    case "$address" in /*) [ -z "$(ls -A "$address" | grep -vx 'lost+found')" ] || [ -f "$address/config" ] \
      || { echo "The folder $address holds other files: name an empty one. Nothing was changed." >&2; return 1; };; esac
    store_run 'docker run --rm' 'timeout "$STORE_WAIT" restic init' > .install-lock/store.log 2>&1 || {
      if grep -q 'already \(exists\|initialized\)' .install-lock/store.log; then echo "gtmworks already keeps backups at $address: run this again and give the password of that store." >&2
      else store_says .install-lock/store.log; fi
      echo 'Nothing was changed.' >&2; return 1; }
  else store_step 'docker run --rm' answers || { echo 'Nothing was changed.' >&2; return 1; }; fi
  store_step 'docker run --rm' '
    restic unlock
    printf gtmworks | timeout "$STORE_WAIT" restic backup --stdin --stdin-filename probe --host gtmworks-probe --tag probe
    [ "$(timeout "$STORE_WAIT" restic dump --no-lock --tag probe latest /probe)" = gtmworks ]
    timeout "$STORE_WAIT" restic forget --tag probe --unsafe-allow-remove-all
    timeout 600 restic prune --max-unused unlimited
  ' || {
    echo 'gtmworks could not write, read and remove a small file there, so the store is not used.' >&2
    [ -z "$made" ] || printf 'The store was made all the same. Once this is put right, run the command again and give it this password: %s\n' "$password" >&2
    return 1; }
  store_snapshots || return 1
  newest=$(store_list newest) || return 1
  own=$(store_list newest "$(store_id)") || return 1
  store_save "$store_file" || return 1
  store_file=.env.install
  # One another server made says nothing of when this one was last backed up.
  [ -z "$own" ] || printf '%s\n' "$own" > "$store_record"
  echo "Backups go to $address from now on: the nightly one, and gtmworks backup."
  case "$address" in /*) [ "$(stat -c %d "$address")" != "$(stat -c %d .)" ] || echo 'This folder is on the same disk as gtmworks, so its backups are lost with that disk: a bucket, or a folder on another disk, outlives it.';; esac
  if [ -n "$made" ]; then
    printf '\nThe password of the store, shown this once:\n\n  %s\n\n' "$password"
    echo 'Keep it away from this server, with the address and the keys. A new server needs all of them to bring the backups back, and the copy in .env.install is lost with this one. Nobody can read the backups without it.'
  elif [ -n "$newest" ]; then
    echo "The store holds backups; the newest is ${newest% *}. gtmworks backups lists them."
    [ "$newest" = "$own" ] || echo 'Another server made it. That server may be gone, and this one lets none of its backups go; if it still runs, give one of the two a store of its own.'
  fi
}
# The files written since the second $1, archived into $2 (#4451): in Storage, every Engine's volume and every work folder,
# without what a backup leaves out. The updater runs it before it puts back a backup an earlier try took, whose restore
# replaces them all. What writes them is stopped by then, so an Engine's SQLite file goes with its `-wal`: where one of a
# database's files changed, all of them are taken. A file counts as written by its last change (ctime, which no program
# can set back). No file written since leaves no archive.
save_since() {
  volumes ro --log-driver none -e "SINCE=$1" "$alpine_image" sh -ec '
    cd /'"$backup_left_out"'
    roots="var/lib/storage engines work"
    find $roots \( "$@" \) -prune -o -name "*
*" -print > /tmp/broken
    if [ -s /tmp/broken ]; then
      echo "A file name holds a line break, so what was written cannot be saved: rename it first. $(head -c 300 /tmp/broken)" >&2
      exit 1
    fi
    find $roots \( "$@" \) -prune -o -type f -exec stat -c "%Z %n" {} + > /tmp/files
    awk -v since="$SINCE" "{ name = \$0; sub(/^[0-9]+ /, \"\", name); database = name; sub(/-(wal|shm|journal)\$/, \"\", database) }
      NR == FNR { if (\$1 >= since) written[database] = 1; next }
      database in written { print name }" /tmp/files /tmp/files > /tmp/written
    [ ! -s /tmp/written ] || tar -czf - --no-recursion -T /tmp/written
  ' > .install-lock/written.tgz || return 1
  if [ ! -s .install-lock/written.tgz ]; then echo 'No file was written since the backup.'; return 0; fi
  # Read back whole before anything it holds is replaced.
  docker run --rm -i "$alpine_image" tar -tzf - < .install-lock/written.tgz > /dev/null || return 1
  mv .install-lock/written.tgz "$2"
}
# A cutover whose first line is `-- drops tables` drops tables for good: ADR 0036 item 6 drops one only after a full
# backup that was checked (#1295). So a run that would apply such a cutover the database has not applied yet backs up the
# whole install before its first migration, as `backup` does and where it puts one (the store this install names, or
# backups/), checks it as a restore does, and names it. The release that still serves keeps serving while it copies, and
# what the copy holds still for a moment runs again as it was, never recreated from this release's files. A backup that is not written, or fails
# its check, stops the run
# before any migration, so nothing is dropped and that release keeps serving. A fresh database has nothing to drop, and
# a run with no such cutover to apply takes no backup.
backup_before_drop() {
  marked=
  for file in supabase/migrations/*_cutover.sql; do
    [ -f "$file" ] && [ "$(head -n 1 "$file")" = '-- drops tables' ] || continue
    marked="$marked ${file##*/}"
  done
  [ -n "$marked" ] || return 0
  unread='Could not read which migrations this database has applied, so nothing was migrated: start gtmworks, then run this again.'
  recorded=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    "select to_regclass('gtmworks_install.schema_migrations') is not null;") \
    || { echo "$unread" >&2; return 1; }
  [ "$recorded" = t ] || return 0
  compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    'select name from gtmworks_install.schema_migrations;' > .install-lock/applied \
    || { echo "$unread" >&2; return 1; }
  dropping=
  for name in $marked; do grep -Fxq "$name" .install-lock/applied || dropping="$dropping $name"; done
  [ -n "$dropping" ] || return 0
  # An install the previous release made runs its one Engine in the install project, which no backup of this release
  # holds (#378, C6): it moves to its own Engine with an update that drops nothing first.
  if previous_release_engine; then
    echo "This update drops tables (${dropping# }), and its backup cannot hold the Engine this install still runs in its old container. Nothing was migrated, and the release you run keeps serving: update to v0.3.0 first, then run this update again." >&2
    return 1
  fi
  echo "This update drops tables (${dropping# }): it backs up the whole install first, and checks the backup. gtmworks keeps serving while it copies; the database, the stored files and every Engine and work sandbox are held still for a moment at the end of the copy."
  backup_engines_list || { echo "Could not read this install's Engine records, so nothing was backed up or migrated." >&2; return 1; }
  if [ -n "$(store_setting '')" ]; then
    store_backup || { echo 'The backup to the store failed, so nothing was migrated or dropped: the release you run keeps serving.' >&2; return 1; }
    echo "Backup: $store_name"
    return 0
  fi
  backup_archive "$PWD/backups" || { echo 'The backup could not be written, so nothing was migrated: the release you run keeps serving.' >&2; return 1; }
  # An archive that failed its check keeps a name no restore or pruning of backups/ takes for a backup (gtmworks-*.tgz).
  if ! check_new_archive; then
    set_aside_failed "$archive"
    echo "The backup $archive.failed-check did not pass its check (above), so this update stopped before any migration: nothing was dropped, and the release you run keeps serving. That archive cannot be restored; remove it, then run the update again." >&2
    return 1
  fi
  # What the check took out holds the install's keys: it does not wait for the rest of the update.
  rm -rf "$checked"
  echo "Backup: $archive"
  echo 'The backup passed its check.'
}
# #1686: an Add-on's install or update does not migrate (that is the full install's: its lock, staged `_cutover` order and
# backup before drops, ADR 0023), so it must not replace a working container when the checkout is newer than the database:
# the Add-on would start, report its version, and then fail every request that needs the migration. It reads the applied
# names as `backup_before_drop` does and refuses before anything is built, pulled, started or written when one is missing.
addon_migrations_applied() {
  # How this install applies its migrations: a source checkout's installer, or the gtmworks command a release install
  # keeps (its installer is ./install.sh at the install's root, not under scripts/).
  install_command='sh scripts/install.sh'
  [ -z "$release_image" ] || install_command='gtmworks install'
  unread="Could not read which migrations this install's database has applied, so the $1 Add-on was not installed or updated and nothing was built or started: run $install_command, then run this again."
  recorded=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    "select to_regclass('gtmworks_install.schema_migrations') is not null;") \
    || { echo "$unread" >&2; return 1; }
  test "$recorded" = t || { echo "$unread" >&2; return 1; }
  compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    'select name from gtmworks_install.schema_migrations;' > .install-lock/applied \
    || { echo "$unread" >&2; return 1; }
  # The verification files are not migrations, as apply_migrations skips them, so their names are never recorded.
  missing=
  for file in supabase/migrations/*.sql; do
    case "$file" in *.verify.sql) continue;; esac
    [ -f "$file" ] || continue
    grep -Fxq "${file##*/}" .install-lock/applied || missing="$missing ${file##*/}"
  done
  [ -n "$missing" ] || return 0
  echo "This install's database has not applied migrations this copy carries (${missing# }): installing or updating an Add-on does not migrate, so nothing was built or started. Run $install_command first, then run this again: the Add-on runs as it did." >&2
  return 1
}
# What the backup before a drop stopped, started again as it was: `compose start` and `docker start` recreate nothing, so
# the release that serves keeps its own containers. `compose start` starts the install's services in their order (the
# database first); each container that ran before must be running again, and healthy where it has a health check, and
# each one Docker was restarting is started again, named, and not waited for (#3084). It
# runs once: a run whose containers did not all come back says so and is not waited on again by the exit handler.
started_again() {
  backup_stopped=no
  compose start > /dev/null || true
  status_again=0
  # Start every container the backup stopped, and name the ones Docker was restarting: they are started again and not
  # waited for, as they were not healthy before (#3084).
  while read -r container state; do
    [ -n "$container" ] || continue
    if [ "$state" = restarting ]; then
      echo "The container $container was restarting before the backup stopped it, so the backup starts it again and does not wait for its health."
    fi
    [ "$(docker inspect -f '{{.State.Running}}' "$container" 2> /dev/null)" = true ] || docker start "$container" > /dev/null || status_again=1
  done < .install-lock/backup-stopped
  # Each container that ran before must run again, and healthy where it has a health check.
  while read -r container state; do
    [ -n "$container" ] || continue
    [ "$state" != restarting ] || continue
    seconds=${GTMWORKS_ENGINE_WAIT:-300}
    until [ "$(docker inspect -f '{{.State.Running}} {{if .State.Health}}{{.State.Health.Status}}{{else}}healthy{{end}}' "$container" 2> /dev/null)" = 'true healthy' ]; do
      seconds=$((seconds-1))
      [ "$seconds" -gt 0 ] || { status_again=1; echo "The container $container did not start again after the backup: run the install command again." >&2; break; }
      sleep 1
    done
  done < .install-lock/backup-stopped
  # The updater reads this line as proof the backup left something stopped (#3098), so it is said once, word for word.
  [ "$status_again" = 0 ] || { echo 'Not everything the backup stopped started again: run the install command again.' >&2; return 1; }
}
# The files of the release this installer is, from its image, pulled already, into the install folder.
release_files() {
  # The app image this update replaces (#2110), read before the record goes: the clean-up at the end keeps it for a
  # go-back, and a restore's own final update runs the release it just put back, so it has no other release to remove.
  if [ "$operation" = update ]; then previous_release_image=$(cat .install-release 2> /dev/null || true); fi
  # From here the files on disk belong to this release until the run finishes, so backup and restore wait for that. An
  # update whose Engines go back records the previous release again (keep_previous_release, #583).
  rm -f .install-release
  # The image carries what a checkout holds for the install: migrations, database and gateway files, lib/install-env.mjs.
  # The migrations are replaced, not merged, so a rolled-back release leaves none of its own to apply again. The folder is
  # emptied, never removed, and files are overwritten in place: the running db and gateway bind-mount these by inode, so a
  # folder made anew would leave psql reading the old, deleted one.
  docker run --rm --user "$(id -u):$(id -g)" -v "$PWD:/install" "$release_image" \
    sh -ec 'mkdir -p /install/supabase/migrations; find /install/supabase/migrations -mindepth 1 -delete; cp -R /app/install/. /install/'
}
# Whether this install holds nothing yet, the only kind a plain restore fills; the words are what a refusal says became of it.
empty_install() {
  empty=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    'select not exists(select 1 from public.companies) and not exists(select 1 from auth.users) and not exists(select 1 from storage.objects);') \
    || { echo "Could not ask this install's database whether it is empty, so nothing was restored. $1 Start gtmworks (gtmworks install), then run this again." >&2; return 1; }
  test "$empty" = t || { echo "Restore requires an empty install, and this one holds data. $1 To put a backup in the place of that data, name the release to run it on: gtmworks restore <archive> --version <release>." >&2; return 1; }
}
# The containers the stop path stops, each with the state it is in: the install's services, then every Engine and its work
# sandbox, one listing per container so none can slip between two (#3084, #3168). It fails when any listing fails, so
# nothing stops that would not be started again.
stop_listed() {
  docker ps --filter 'label=com.docker.compose.project=gtmworks-install' --filter status=running --filter status=restarting --format '{{.ID}} {{.State}}' || return 1
  for name in $(engine_names); do
    docker ps --filter "name=^$(engine_project "$name")$" --filter status=running --filter status=restarting --format '{{.ID}} {{.State}}' || return 1
    docker ps --filter "name=^$(sandbox_container "$name")$" --filter status=running --filter status=restarting --format '{{.ID}} {{.State}}' || return 1
  done
}
# The one check of a backup archive, made before anything stops or changes: only the backup's own entries, none outside
# it, each of them present, and every Company's Engine with its data and a usable key (#378, T4). It sets engines_layout,
# hermes_data and engine_keys for the restore that follows. get.sh runs it as `check-restore`, so a restore --version asks
# the same questions of the target release's own installer.
# The archive is read once (#4340), however many Engines it holds: a gzip archive has no index, so every question asked of
# it apart would read all of it again. read_backup leaves what the check and the restore need in $checked.
checked=.install-lock/checked
check_backup() {
  # This function runs left of `||`, where errexit is off: a read that fails is reported and refused here, never read as
  # an empty or a half archive (#378, C12).
  read_backup "$1" || { echo 'Could not read the backup.' >&2; return 1; }
  check_read
}
# The same check of what was read of a backup into $checked, from an archive (read_backup) or from the store (store_read).
check_read() {
  # `entries` names entries and no member type. A symbolic or hard link member could make a restore write outside the
  # volumes it replaces, so `listing` holds each entry's mode too, and any link member is refused (#378, C15).
  # BusyBox (Alpine 3.21) lists a symbolic link as `l... name -> target` and a hard link as a regular `-...` member with
  # ` -> target`; GNU tar marks a hard link `h` or `link to`. Any of these is refused, and the first is named, so a
  # refusal reads without opening the archive (#1803). What follows a member's time in `listing` is its name in `entries`
  # and nothing more, unless it is a link: a file is judged by that and never by the words of its own name, as an Agent's
  # "How to link to your shop.md" and "Lead -> Sale.png" are files like any other.
  refused=$(LC_ALL=C awk '
    FILENAME == ARGV[1] { name[FNR] = $0; names = FNR; next }
    { listed = FNR }
    /^[lh]/ || !match($0, / [0-9]+-[0-9][0-9]-[0-9][0-9] [0-9][0-9]:[0-9][0-9](:[0-9][0-9])? /) || substr($0, RSTART + RLENGTH) != name[FNR] { print; found = 1; exit }
    END { if (!found && listed != names) print "its two lists of entries differ" }' "$checked/entries" "$checked/listing") || return 1
  [ -z "$refused" ] || { echo "Unsafe backup path. The first refused entry: $refused" >&2; return 1; }
  while IFS= read -r entry; do
    case "$entry" in /*|*/../*|../*|*/..) echo "Unsafe backup path. The first refused entry: $entry" >&2; return 1;; esac
    case "$entry" in .env.install|engines.list|var/lib/postgresql/data/*|etc/postgresql-custom/*|var/lib/storage/*|opt/data|opt/data/*|engines|engines/*|.engines|.engines/*|work|work/*) ;; *) echo 'Unrecognised backup.' >&2; return 1;; esac
  done < "$checked/entries"
  for entry in var/lib/postgresql/data/ etc/postgresql-custom/ var/lib/storage/ .env.install; do
    grep -Fx "$entry" "$checked/entries" >/dev/null || { echo 'Incomplete backup.' >&2; return 1; }
  done
  [ -f "$checked/env.install" ] || { echo 'Could not read the backup.' >&2; return 1; }
  # A backup of this release names in engines.list every Engine its Companies name (#378, C4): each must be in the archive
  # with its data and its key, or a Company would come back without its own Engine. An archive without that list was made
  # by a release before it, and keeps the rules below.
  # Only this release writes the per-Engine layout, and it always writes engines.list with it: such an archive without its
  # list has lost part of itself and is refused. The one-Engine layout of earlier releases has no list.
  if grep -q '^engines/' "$checked/entries" && ! grep -Fxq 'engines.list' "$checked/entries"; then
    echo 'Incomplete backup.' >&2; return 1
  fi
  if grep -Fxq 'engines.list' "$checked/entries"; then
    [ -f "$checked/engines.list" ] || { echo 'Could not read the backup.' >&2; return 1; }
    while IFS= read -r name; do
      [ -n "$name" ] || continue
      printf '%s\n' "$name" | grep -Eq '^[a-z0-9-]+$' \
        || { echo "The backup names an Engine folder that is not usable: $name" >&2; return 1; }
      grep -Fxq "engines/$name/" "$checked/entries" \
        && grep -Fxq ".engines/$name/.env" "$checked/entries" \
        || { echo 'The backup does not hold an Engine for every Company.' >&2; return 1; }
    done < "$checked/engines.list"
  fi
  # Every Company runs on its own Engine (ADR 0018), so an archive made by this release holds one data folder per Engine
  # under engines/, named as its folder under .engines/ (where its key is). An archive made before that holds the first
  # Engine's data at opt/data and its key in .engines/first/.env, or, older still, in .env.install. An archive naming an
  # Engine without its data, data without its key, or both layouts at once cannot be fully restored: say so here, before
  # anything stops or changes.
  engines_layout=no
  if grep -Eq '^engines/' "$checked/entries"; then engines_layout=yes; fi
  engine_data=$(sed -n 's#^engines/\([^/][^/]*\)/.*#\1#p' "$checked/entries" | sort -u)
  engine_key_folders=$(sed -n 's#^\.engines/\([^/][^/]*\)/\.env$#\1#p' "$checked/entries" | sort -u)
  # An archive from before #349 holds no Engine data: the install restores as it did, and says what the backup left out.
  hermes_data=no
  if grep -Eq '^opt/data/?$' "$checked/entries"; then hermes_data=yes; fi
  # An archive from before #385 holds no .engines/: its key is in .env.install, and this installer moves it into the
  # Engine's own file below, as an update does.
  engine_keys=no
  if grep -Eq '^\.engines/first/\.env$' "$checked/entries"; then engine_keys=yes; fi
  if [ "$engines_layout" = yes ]; then
    if [ "$hermes_data" = yes ]; then echo 'Unrecognised backup.' >&2; return 1; fi
    test "$engine_data" = "$engine_key_folders" || { echo 'The backup does not hold an Engine for every Company.' >&2; return 1; }
    if [ -n "$engine_data" ]; then
      printf '%s\n' "$engine_data" | grep -qx first || { echo 'The backup does not hold an Engine for every Company.' >&2; return 1; }
      hermes_data=yes
    fi
  else
    test -z "$(printf '%s\n' "$engine_key_folders" | grep -vx first | grep .)" \
      || { echo 'The backup does not hold an Engine for every Company.' >&2; return 1; }
  fi
  # Every Company's work folder (#399): an archive made by this release holds one under work/ for each Engine it holds,
  # named as that Engine's folder, and no other; an archive made before it holds none, and its Companies get empty work
  # folders. One that holds work folders for some Engines and not others, or one without its Engine, or work folders in
  # the one-Engine layout, cannot be fully restored.
  work_folders=no
  if grep -Eq '^work/' "$checked/entries"; then
    work_folders=yes
    test "$engines_layout" = yes || { echo 'Unrecognised backup.' >&2; return 1; }
    work_names=$(sed -n 's#^work/\([^/][^/]*\)/.*#\1#p' "$checked/entries" | sort -u)
    test "$work_names" = "$engine_data" || { echo "The backup does not hold a work folder for every Company's Engine." >&2; return 1; }
  fi
  # An archive is not trusted with an Engine folder's name or its whole file (#378, X2): each Engine folder is named like
  # an Engine, and only its ENGINE_KEY is taken (64 hex characters), and its Company's sandbox limits (#396) when they
  # are a size and a number of CPUs, which this installer writes from below with this release's own
  # ENGINE_NAME/ENGINE_VOLUME/ENGINE_NETWORK. A file that could point the install network or the database's volume at
  # something else is never used.
  for name in $engine_key_folders; do
    printf '%s\n' "$name" | grep -Eq '^[a-z0-9-]+$' \
      || { echo "The backup names an Engine folder that is not usable: $name" >&2; return 1; }
    engine_file=$(cat "$checked/engine.$name" 2> /dev/null) || { echo 'Could not read the backup.' >&2; return 1; }
    printf '%s\n' "$engine_file" | sed -n 's/^ENGINE_KEY=//p' | grep -Eqx '[a-f0-9]{64}' \
      || { echo "The backup's Engine $name has no usable key." >&2; return 1; }
    check_limits "$(printf '%s\n' "$engine_file" | sed -n 's/^SANDBOX_MEMORY=//p')" "$(printf '%s\n' "$engine_file" | sed -n 's/^SANDBOX_CPUS=//p')" \
      "$(printf '%s\n' "$engine_file" | sed -n 's/^SANDBOX_DISK=//p')" \
      || { echo "The backup's Engine $name names sandbox limits that are not usable." >&2; return 1; }
  done
  return 0
}

# The check of the archive a backup just wrote, with what it cost: the wait for it is the backup's, and an update's (#5816).
check_new_archive() {
  checked_from=$(date +%s)
  check_backup "$archive" || return 1
  echo "The check of the backup took $(( $(date +%s) - checked_from )) seconds and read its $(( ($(wc -c < "$archive") + 1048575) / 1048576 )) MB once."
}

# One pass over the archive $1, in one helper that decompresses it once and hands the same bytes to three readers. It
# leaves in $checked: `entries`, every entry's name; `listing`, every entry with its mode and member type; and the small
# files the check and a restore read, `engines.list`, `env.install` and one `engine.<folder>` for each Engine's .env.
#
# The archive is not trusted, and nothing is known to be safe until the listing is whole. So only those files are
# unpacked, into an empty folder of the helper's own that goes with it, and only a regular file at one of those exact
# paths is copied out, under a name written here: a link in the archive can neither place a file on this machine nor bring one of its files back. The
# archive comes in on standard input, as get.sh hands it over, so it needs no second copy on the disk.
#
# Node hands the bytes on, in parts as large as a pipe holds: BusyBox tee moves 1 KB at a time, and reading a backup back
# took longer than compressing it (#5816). The shell opens the readers' pipes, so a Node that cannot start ends their
# wait too, and the backup is refused as unread. gzip and tar are still BusyBox's, as a restore's are.
read_backup() {
  rm -rf "$checked" && mkdir "$checked" || return 1
  docker run --rm -i -v "$PWD/$checked:/checked" "$node_image" sh -ec '
    mkdir /tmp/members
    mkfifo /tmp/listed /tmp/unpacked
    # Each reader takes the stream to its end even where its tar gave up, so none holds the others up.
    { tar -tvf - > /checked/listing || : > /tmp/unread; cat > /dev/null; } < /tmp/listed &
    {
      # tar fails for a name the archive does not hold, which an older archive may not. Any other failure takes nothing
      # out, and the check above, which reads the listing first, says why the archive is refused.
      tar -xf - -C /tmp/members .env.install engines.list ".engines/*/.env" 2> /tmp/failed \
        || grep -Eqix "tar: ([.]env[.]install|engines[.]list|[.]engines/[*]/[.]env): not found in archive" /tmp/failed \
        || { cat /tmp/failed >&2; : > /tmp/untaken; }
      cat > /dev/null
    } < /tmp/unpacked &
    { gzip -dc || : > /tmp/unread; } | { node -e "
      const part = Buffer.allocUnsafe(1048576);
      for (let size; (size = fs.readSync(0, part)) > 0;)
        for (const reader of [1, 3, 4]) for (let sent = 0; sent < size;) sent += fs.writeSync(reader, part, sent, size - sent);
    " 3> /tmp/listed 4> /tmp/unpacked || : > /tmp/unread; } | { tar -tf - > /checked/entries || : > /tmp/unread; cat > /dev/null; }
    wait
    [ ! -e /tmp/unread ]
    [ ! -e /tmp/untaken ] || exit 0
    take() { if [ -f "$1" ] && [ ! -L "$1" ]; then cat "$1" > "/checked/$2"; fi; }
    take /tmp/members/.env.install env.install
    take /tmp/members/engines.list engines.list
    for file in /tmp/members/.engines/*/.env; do
      name=${file%/.env}
      name=${name##*/}
      case "$name" in *[!a-z0-9-]*) continue;; esac
      take "$file" "engine.$name"
    done
  ' < "$1"
}

operation=${1:-install}
# A backup that was killed while it held the install (#3079) left .install-paused: the next run of the installer, the
# updater's minute tick included, lets every container it names run again before it does anything else.
if [ -f .install-paused ]; then
  if backup_release; then echo 'A backup that stopped while it held the install left containers paused: they run again.' >&2
  else echo 'A backup that stopped while it held the install left containers paused, and they could not all run again: run the install command again.' >&2; fi
fi
# Compose replaces a container by making the new one under the old one's ID and its name (36ecfe30c967_gtmworks-engine-first),
# then removing the old one and giving the new one the name alone. A run cut off in between left the half made one, and every
# start after it failed: Compose took it for the service, which nothing else finds under that name. This run holds the lock,
# so none is being made now: one whose place is taken goes, and one whose old container is gone already gets its name.
settle_half_made() {
  sh_made=$(docker ps -a --filter label=com.docker.compose.project --format '{{.ID}} {{.Label "com.docker.compose.project"}} {{.Names}}' 2> /dev/null \
    | grep -E '^[0-9a-f]+ gtmworks-(install|engine-[a-z0-9-]+) [0-9a-f]{12}_gtmworks-[a-z0-9-]+$') || return 0
  printf '%s\n' "$sh_made" | while read -r sh_id _ sh_name; do
    sh_name=${sh_name#*_}
    if docker inspect "$sh_name" > /dev/null 2>&1; then docker rm -f "$sh_id" > /dev/null
    else docker rename "$sh_id" "$sh_name" && docker start "$sh_id" > /dev/null; fi || echo "A half made container of $sh_name could not be put right: the next run tries again." >&2
  done
}
# And one that was cut off after it had stopped containers by name: they start again. Not in the run a copy of the database
# is put back with, whose own start of them comes at its end (GTMWORKS_LEAVE_STOPPED, scripts/get.sh restore_database).
if [ -f .install-stopped ] && [ -z "${GTMWORKS_LEAVE_STOPPED:-}" ]; then
  if start_stopped; then echo 'A run that stopped in the middle left containers stopped: they run again.' >&2
  else echo 'A run that stopped in the middle left containers stopped, and they do not all run yet: the next run tries again.' >&2; fi
fi
agents_undo_all
if [ -n "$release_image" ]; then
  # Release mode replaces the install files below; a checkout's own copies of them are source code.
  test ! -e scripts/install.sh || {
    echo 'A release install runs in its own directory, not in a source checkout: run sh scripts/install.sh here.' >&2; exit 1; }
  # A compose file from another release would migrate one version and start another.
  grep -qF "image: $release_image" docker-compose.install.yml || {
    echo "docker-compose.install.yml is not from the release of $release_image: download both files of one release." >&2; exit 1; }
  # The work sandbox image is part of the release too: one written without it would leave every Company's sandbox
  # with an image the release did not pin (#392).
  test -n "$sandbox_image" || {
    echo "This release names no work sandbox image: download both files of one release." >&2; exit 1; }
  # Backup and restore restart the stack without migrating, so they run only with the files of the release it runs.
  # A restore in place brings its release's files itself (release_files), over data another release may have left.
  case "$operation" in backup|restore)
    [ "$operation" = restore ] && [ "${3:-}" = in-place ] || test "$(cat .install-release 2>/dev/null)" = "$release_image" || {
      echo "This install does not run $release_image yet: run sh install.sh update first, or use the files of the release it runs." >&2; exit 1; };;
  esac
fi
# A restore that was cut off once it had begun to replace the data left .install-restoring: the archive it was putting back,
# or `restored` once all of it was back and only the start was left. Data that is half back is never started, migrated or
# copied: the restore runs again (the updater does so by itself, scripts/get.sh restore_again).
restoring=$(sed -n 1p .install-restoring 2> /dev/null || true)
case "$restoring" in ''|restored) ;; *) case "$operation" in
  install|update|backup)
    # One to a release (scripts/get.sh restoring_file) is run again with that release.
    restoring_to=$(sed -n 2p .gtmworks-restoring 2> /dev/null || true)
    echo "A restore of $restoring stopped in the middle, and only a part of its data is back. Run it again: gtmworks restore '$restoring'${restoring_to:+ --version $restoring_to --yes --no-backup}" >&2; exit 1;;
  disks) return 0;;
esac;; esac
if [ "$operation" = backup ]; then
  # Nor is an Engine's data half put back after an update (engine_data_back): the next install or update makes it whole.
  for half in .engines/*/.data-half; do
    [ ! -f "$half" ] || { echo 'The data of an Engine is only half back after an update that stopped: run gtmworks install first. Nothing was archived.' >&2; exit 1; }
  done
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  refuse_previous_release_engine || exit 1
  # An install with Engine folders that this installer has not updated yet runs Engines this release cannot start again
  # where Docker cannot hold them still and the backup stops them instead: it is refused before anything is held.
  [ ! -f "$(engine_folder first)/.env" ] || [ -n "$(work_sandbox_ref)" ] || { echo 'This install has not been updated to this release yet: run sh scripts/install.sh update first. Nothing was stopped or archived.' >&2; exit 1; }
  destination=${2:-backups}
  # An install that names a store backs up there, and writes no archive (#5818); a folder a person names takes one all the same.
  to_store=
  if [ -z "${2:-}" ] && [ -n "$(store_setting '')" ]; then to_store=yes; else mkdir -p "$destination"; fi
  complete_env "$PWD/.env.install"
  backup_engines_list \
    || { echo "Could not read this install's Engine records: start gtmworks (sh scripts/install.sh), then run this again. Nothing was archived." >&2; exit 1; }
  if [ -n "$to_store" ]; then
    store_backup || {
      echo "The backup to the store failed, so there is none from this run, and nothing was removed from the store. $(sed -n '1s/^\([^ ]*\) .*/The last good one there is \1./p' "$store_record" 2> /dev/null | grep . || echo 'It holds no good one of this install yet.')" >&2
      exit 1; }
    echo "Backup: $store_name"
    return
  fi
  # gtmworks serves through the whole backup (#3079): nothing stops, and the writers are held still only for the copy's
  # last moment (backup_archive).
  backup_archive "$destination" || exit 1
  # Checked as a restore checks it (#378, T4), so a backup an update or a person takes is one that restores. One that
  # fails keeps a name no restore or pruning of backups/ takes for a backup (gtmworks-*.tgz).
  if ! check_new_archive; then
    set_aside_failed "$archive"
    echo "The backup $archive.failed-check did not pass its check (above): it cannot be restored. Nothing was changed, and gtmworks keeps serving; remove that archive, then back up again." >&2
    exit 1
  fi
  echo 'The backup passed its check.'
  echo "Backup: $archive"
  return
elif [ "$operation" = restore ]; then
  # `restore <name> in-place` (#5819, scripts/get.sh op_restore) puts a backup of the store, made on this very release, over
  # the data that is here. Nothing runs by then, and nothing starts until it is whole: not what it stops, if it fails.
  in_place=${3:-}
  test -f .env.install && [ "$in_place" = "${in_place:+in-place}" ] && { [ -n "$in_place" ] || test -f "${2:-}"; } \
    || { echo 'Usage: sh scripts/install.sh restore <archive> (into an empty install) | restore <name> in-place (from the store, over the data that is here)' >&2; exit 1; }
  refuse_previous_release_engine || exit 1
  if [ -n "$in_place" ]; then
    [ -z "$release_image" ] || { pull_unless_held "$release_image"; release_files; }
    store_checked "$2" || exit 1
  else
  [ "$restoring" != restored ] || { echo 'The data of a restore is back, and starting it did not finish: run gtmworks install.' >&2; exit 1; }
  # The restore checks and unpacks one copy of its own, so what goes back is what passed the check whatever happens to
  # the archive meanwhile.
  cp "$2" .install-lock/backup.tgz || { echo "Could not copy the backup into $PWD to restore it: the reason is above (most often that disk is full). The backup itself was not judged: free space, then run this again." >&2; exit 1; }
  check_backup .install-lock/backup.tgz || exit 1
  # Asked before anything stops, so a restore typed on an install that serves costs its people and their Agents nothing. An
  # archive that cannot be restored is told first, whatever the install holds.
  [ -n "$restoring" ] || empty_install 'Nothing was stopped or changed.' || exit 1
  fi
  cat "$checked/env.install" > .env.install.tmp
  # Where this server's backups go is its own choice (#5818): a store the backup names may be another server's, which still
  # writes there, and the one named here is where this backup came from.
  if grep -q '^GTMWORKS_BACKUP_STORE' .env.install .env.install.tmp; then
    { grep -v '^GTMWORKS_BACKUP_STORE' "$checked/env.install"; grep '^GTMWORKS_BACKUP_STORE' .env.install || true; } > .env.install.tmp
  fi
  complete_env "$PWD/.env.install.tmp"
  docker run --rm --env-file "$(env_without_store .env.install.tmp)" -v "$PWD/lib:/code:ro" "$node_image" node /code/install-env.mjs validate complete
  settle_half_made
  [ -n "$in_place" ] || resume=yes
  # Cut off before anything is replaced, what stops here runs again at the next run (start_stopped).
  [ -n "$restoring$in_place" ] || { stop_listed > .install-stopped || { rm -f .install-stopped; echo 'Could not list what runs, so nothing was restored.' >&2; exit 1; }; }
  engine_stop
  engines_stopped "Nothing was restored$([ -n "$in_place" ] || echo ', and what was stopped starts again')." || exit 1
  compose stop web worker gateway auth rest storage
  # A restore run again over the half of itself that a cut left has no install to ask, and no data but its own.
  if [ -z "$restoring$in_place" ]; then
    empty_install 'What was stopped starts again.' || exit 1
  fi
  # A backup of the store is written down by its name, an archive by its whole path.
  restored_from=$2
  [ -n "$in_place" ] || case "$2" in /*) ;; *) restored_from=$PWD/$2;; esac
  printf '%s\n' "$restored_from" > .install-restoring || { echo 'Could not write down which archive is put back, so nothing was restored.' >&2; exit 1; }
  rm -f .install-stopped
  compose stop db
  # A failed extraction must stay offline, rather than start a partially restored database.
  resume=no
  # This empty install's Engine keys are its own, made a moment ago; the archive's take their place, so each Engine whose
  # data went back answers to the key the archive kept (#385). An archive from before .engines/ keeps the key in
  # .env.install, which first_engine_up below moves into the Engine's own file. The key folders are read first, because each
  # Engine's data goes back into the volume its own folder names.
  rm -rf .engines
  if [ "$engine_keys" = yes ]; then
   # Only each Engine's key and limits come from the archive, as the check above read them: its own file is written here
   # with this release's standard names, so a restored Engine always gets its own container, volume and network (#378, X2).
   for name in $engine_key_folders; do
     engine_file=$(cat "$checked/engine.$name") || exit 1
     key=$(printf '%s\n' "$engine_file" | sed -n 's/^ENGINE_KEY=//p')
     if [ "$name" = first ]; then
       write_engine_env first "$key" "$engine_volume" "$(engine_project first)"
     else
       write_engine_env "$name" "$key" "$(engine_project "$name")" "$(engine_project "$name")"
     fi
     # The Company's sandbox limits, checked with the archive above, come back with its key.
     write_limits "$name" "$(printf '%s\n' "$engine_file" | sed -n 's/^SANDBOX_MEMORY=//p')" "$(printf '%s\n' "$engine_file" | sed -n 's/^SANDBOX_CPUS=//p')" \
       "$(printf '%s\n' "$engine_file" | sed -n 's/^SANDBOX_DISK=//p')" || exit 1
   done
  fi
  if [ -n "$in_place" ]; then
    store_in_place "$2" || exit 1
    backup_unstage || true
  elif [ "$engines_layout" = yes ]; then
    # One folder per Engine (#386): each Engine's volume is mounted under its folder's name, emptied, and the archive's
    # data for it goes back where its record's address finds it.
    # Each Company's work folder is emptied too, and gets the archive's when it holds one (#399).
    volumes rw -v "$PWD/.install-lock:/backup:ro" "$alpine_image" sh -ec '
      find /var/lib/postgresql/data /etc/postgresql-custom /var/lib/storage -mindepth 1 -maxdepth 1 -exec rm -rf {} +
      for folder in /engines/*/ /work/*/; do [ -d "$folder" ] || continue; find "$folder" -mindepth 1 -maxdepth 1 -exec rm -rf {} +; done
      # Keep the image UIDs/GIDs and modes instead of resolving owners in this helper.
      if [ "$1" = yes ]; then
        tar -xzpf /backup/backup.tgz --numeric-owner -C / var/lib/postgresql/data etc/postgresql-custom var/lib/storage engines work
      else
        tar -xzpf /backup/backup.tgz --numeric-owner -C / var/lib/postgresql/data etc/postgresql-custom var/lib/storage engines
      fi
    ' sh "$work_folders"
  else
    # An archive from before this release: the first Engine is the install's one Engine, and its data is at opt/data.
    first_volume=$engine_volume
    if [ -f "$(engine_folder first)/.env" ]; then first_volume=$(sed -n 's/^ENGINE_VOLUME=//p' "$(engine_folder first)/.env"); fi
    volumes rw -v "$first_volume:/opt/data" -v "$PWD/.install-lock:/backup:ro" "$alpine_image" sh -ec '
      find /var/lib/postgresql/data /etc/postgresql-custom /var/lib/storage -mindepth 1 -maxdepth 1 -exec rm -rf {} +
      for folder in /engines/*/ /work/*/; do [ -d "$folder" ] || continue; find "$folder" -mindepth 1 -maxdepth 1 -exec rm -rf {} +; done
      if [ "$1" = yes ]; then
        find /opt/data -mindepth 1 -maxdepth 1 -exec rm -rf {} +
        # Keep the image UIDs/GIDs and modes instead of resolving owners in this helper.
        tar -xzpf /backup/backup.tgz --numeric-owner -C / var/lib/postgresql/data etc/postgresql-custom var/lib/storage opt/data
      else
        # An archive from before #349: the Engine volume of this empty install stays as it is.
        tar -xzpf /backup/backup.tgz --numeric-owner -C / var/lib/postgresql/data etc/postgresql-custom var/lib/storage
      fi
    ' sh "$hermes_data"
  fi
  mv .env.install.tmp .env.install
  # All of the data is back: from here gtmworks install finishes what is left, and never the archive over it again.
  echo restored > .install-restoring
  # The archive's database may be an earlier release's (a go-back, or an archive made before the Engines): this
  # release's migrations are applied while only the database is up, before web and the worker read it, exactly as an
  # update applies them to a previous release's database (#378, C3).
  compose up -d --wait --wait-timeout 300 db
  # An archive whose Agents still share a Company or the old `default` profile is restored through an earlier release
  # that still moves them; this release has no move code (#1058). Nothing is migrated or started before the refusal.
  refuse_agents_on_company_profile || return 1
  refuse_moved_main_agent || return 1
  apply_migrations || return 1
  # The Engine's key is adopted before web and the worker are recreated (#378, X3): an archive made before #385 holds its
  # key in .env.install, which the containers read their environment from, so the key moves into the Engine's own file
  # first and the containers never start with it in their environment.
  adopt_engine_key || return 1
  compose up -d --force-recreate --wait --wait-timeout 300
  remove_old_mailbox
  # The restored database says which Add-ons the install had (#1367): each starts again on the data put back.
  addons_again
  # Every Engine starts with its Company's sandbox (#393), so the image the restored install's sandboxes run is recorded
  # first, as an install records it: a release pins it, a checkout builds it once.
  work_sandbox_image || return 1
  # The archive's data is the Engines' own now: a copy a killed update had left belongs to what was there before it.
  for name in $(engine_names); do drop_engine_data_before "$name" || return 1; done
  engines_up
  # The Engines' start stops the worker so a previous release's plugin loop cannot write a profile (#1056); a restore has
  # already started the app, so the worker starts again here and joins the networks of the Engines that started.
  compose start worker || return 1
  join_started_engine_networks || return 1
  # The database now has this release's schema and every Company names one Engine, or names none (an archive made by an
  # earlier release): the record is settled in one transaction, as an update does (#378).
  ENGINE_ADDRESS="$engine_address" ENGINE_KEY="$(engine_key)" compose exec -T -e ENGINE_ADDRESS -e ENGINE_KEY web node scripts/install-engine.mjs || return 1
  # The archive's database decides which Engines its Companies need: an archive that lost an Engine together with its
  # list and key passes the checks above, so every Engine the restored Companies name must have come back (#378, C4).
  restored_engines=$(compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
    'select e.address from public.company_engines e join public.companies c on c.engine_id=e.id;') \
    || { echo "Could not read the restored Companies' Engines." >&2; return 1; }
  for address in $restored_engines; do
    name=$(printf '%s\n' "$address" | sed -n 's#^http://gtmworks-engine-\([a-z0-9-]*\):8642$#\1#p')
    if [ -z "$name" ] || [ ! -f "$(engine_folder "$name")/.env" ]; then
      echo "The restored database names an Engine the backup did not hold ($address): this archive is not complete." >&2
      return 1
    fi
  done
  if [ "$hermes_data" = no ]; then
    echo "The Agents' Hermes data was not in this backup: their knowledge, rules, skills and memory were not restored."
  fi
  # The image the restored install's sandboxes start from is recorded only now that the restore is whole (#393).
  mv .install-lock/work-sandbox-image .work-sandbox-image || { echo 'The restored install could not record its work sandbox image.' >&2; return 1; }
  [ ! -f .install-lock/agents-release ] || mv .install-lock/agents-release "$agents_release_file"
  drop_moved_work_volumes
  # The cutover (ADR 0023), once this release's app answers on the restored database and its worker runs.
  apply_migrations cutover || { echo 'The restore finished, but its cutover migrations did not apply: run the install command again.' >&2; return 1; }
  # The files are this release's and it serves whole, which an install that was made for a restore recorded before it.
  [ -z "$in_place" ] || [ -z "$release_image" ] || printf '%s\n' "$release_image" > .install-release
  rm -f .install-restoring
  return
elif [ "$operation" = store ]; then
  # The backup store (#5818): `store name` asks for one, `store off` goes back to archives, `store list` says what it holds,
  # and `store fetch <name> <archive> [empty]` puts one of its backups on this server for a restore; with `empty`, only for
  # an install that holds nothing yet, which is asked before the download. `store check <name>` makes the check of a restore
  # and downloads nothing; its last line is the release the backup was made on (#5819).
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  case "${2:-}" in
    name) store_name_one || exit 1;;
    off)
      [ -n "$(store_setting '')" ] || { echo 'This install names no backup store: its backups are archives in backups/.'; return; }
      store_off=$(store_setting '')
      store_save || exit 1
      echo "Backups are archives on this server again, in backups/. Nothing was removed from $store_off: its backups are read again by naming it with its password.";;
    list) store_snapshots && store_list list || exit 1;;
    fetch)
      test -n "${4:-}" || { echo 'Usage: sh scripts/install.sh store fetch <name> <archive> [empty]' >&2; exit 1; }
      [ "${5:-}" != empty ] || [ -n "$restoring" ] || empty_install 'Nothing was downloaded or changed.' || exit 1
      store_fetch "$3" "$4" || { echo 'Nothing was restored or changed.' >&2; exit 1; };;
    check)
      store_checked "${3:?Usage: sh install.sh store check <name>}" || { echo "The backup $3 was not read from the store, so it was not used." >&2; exit 1; }
      echo "Release: $(store_list release "$3")";;
    *) echo 'Usage: sh scripts/install.sh store name | off | list | fetch <name> <archive> [empty] | check <name>' >&2; exit 1;;
  esac
  return
elif [ "$operation" = check-restore ]; then
  # get.sh runs this with the target release's own installer before it changes anything (#378, T4): the same check a
  # restore makes, and nothing is stopped, migrated or written.
  test -f "${2:-}" || { echo 'Usage: sh scripts/install.sh check-restore <archive>' >&2; exit 1; }
  check_backup "$2" || exit 1
  echo 'The backup can be restored.'
  return
elif [ "$operation" = same-engines ]; then
  # Before a copy of the database takes the place of the one that serves (#4493, scripts/get.sh restore_database): it must
  # name the same Companies' Engines, as an Engine's key and data are in no copy of the database.
  engine_addresses "${2:?Usage: sh install.sh same-engines <database>}" > .install-lock/copied && engine_addresses postgres > .install-lock/now \
    && cmp -s .install-lock/copied .install-lock/now || exit 1
  return
elif [ "$operation" = leaves-agents ] || [ "$operation" = agents-follow ]; then
  test -n "$release_image" && test -f "${2:-}/.env.install" || { echo "Usage: sh install.sh $operation <install folder> (from the folder of a release)" >&2; exit 1; }
  # Alone in its own shell: the folder it goes to is the install's, and this run's scratch folder is not there.
  ( leaves_agents "$2" ) || exit $?
  return
elif [ "$operation" = save-since ]; then
  # The updater's step before it puts back a backup an earlier try took (#4451, scripts/get.sh). Everything stops first and
  # stays stopped for the restore that follows; when the files cannot be saved, what was stopped starts again as it was.
  case "${2:-}" in ''|*[!0-9]*) false;; *) test -n "${3:-}" && test ! -e "$3";; esac \
    || { echo 'Usage: sh scripts/install.sh save-since <seconds> <new archive>' >&2; exit 1; }
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  stop_listed > .install-lock/backup-stopped || { echo 'Could not list what runs, so nothing was saved.' >&2; exit 1; }
  backup_stopped=yes
  cp .install-lock/backup-stopped .install-stopped || exit 1
  engine_stop
  engines_stopped 'Nothing was saved, and what was stopped starts again.' || exit 1
  compose stop || { echo 'The services did not all stop, so nothing was saved; what was stopped starts again.' >&2; exit 1; }
  save_since "$2" "$3" || { echo 'Could not save the files written since the backup (the lines above say why; most often the disk is full); what was stopped starts again.' >&2; exit 1; }
  backup_stopped=no leave_stopped=yes
  return
elif [ "$operation" = update ] && [ -n "$release_image" ]; then
  keep_previous_engine || exit 1
  engine_files=kept
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  test -z "${2:-}" || { echo 'A release install updates to the next release: put its docker-compose.install.yml and install.sh here, then run sh install.sh update.' >&2; exit 1; }
  refuse_several_companies || return 1
  refuse_agents_on_company_profile || return 1
  refuse_moved_main_agent || return 1
  refuse_one_engine_update || return 1
elif [ "$operation" = update ] && [ "$GTMWORKS_UPDATE_DOWNLOADED" = 1 ]; then
  # The installer the update downloaded, which finishes it with its own steps: its migrations in their stages (ADR 0023),
  # its work sandbox image and keys, its Engines. The installer that downloaded it may be older than the profile guard
  # (#1058), so the downloaded one asks it too before anything changes.
  if ! refuse_agents_on_company_profile; then
    echo "The new release's files are already on disk; no migration ran and the running release still serves. Run sh scripts/install.sh update v0.3.0 first, then run this update again." >&2
    return 1
  fi
  refuse_moved_main_agent || return 1
  # The run that downloaded it kept the previous release's Engine files in the scratch folder this one inherited. An
  # installer from before #479 listed no sandbox parts beside them; nothing of a sandbox is made yet, so the list is
  # made here.
  engine_files=kept
  [ -f .install-lock/previous-engine/sandbox-parts ] || keep_sandbox_parts || exit 1
elif [ "$operation" = update ]; then
  keep_previous_engine || exit 1
  engine_files=kept
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  ref=${2:-main}
  case "$ref" in ''|*[!a-zA-Z0-9._/-]*) echo 'Invalid version reference.' >&2; exit 1;; esac
  refuse_several_companies || return 1
  # A release that still moves Agents is the way out for an install the guard would refuse: download it, let its worker
  # finish the move, then run this update again (#1058, #1096).
  case "$ref" in v0.2.*|v0.3.*) ;; *) refuse_agents_on_company_profile || return 1; refuse_moved_main_agent || return 1; refuse_one_engine_update || return 1;; esac
  # The repository, by the owner its one place names (lib/repository.json in this checkout, #1217).
  repository=$(sed -n 's/^ *"owner": *"\([a-zA-Z0-9-]*\)".*/\1/p' lib/repository.json 2> /dev/null || true)/gtmworks
  [ "$repository" != /gtmworks ] || { echo 'lib/repository.json names no owner: this checkout is not whole.' >&2; exit 1; }
  echo "Downloading update source: $ref"
  # An extra CA the install lane names (GTMWORKS_EXTRA_CA, a cloud session's re-signing network, #3641) goes to the
  # download beside alpine's own roots, through the install folder the container already mounts; a real install names
  # none, and the download trusts alpine's roots alone, as it always did.
  rm -f .install-lock/extra-ca.crt
  if [ -n "${GTMWORKS_EXTRA_CA:-}" ] && [ -f "$GTMWORKS_EXTRA_CA" ]; then cp "$GTMWORKS_EXTRA_CA" .install-lock/extra-ca.crt; fi
  docker run --rm -e GH_TOKEN -v "$PWD:/install" "$alpine_image" sh -ec '
    if [ -f /install/.install-lock/extra-ca.crt ]; then
      cat /etc/ssl/certs/ca-certificates.crt /install/.install-lock/extra-ca.crt > /tmp/ca.crt
      export SSL_CERT_FILE=/tmp/ca.crt
    fi
    if [ -n "${GH_TOKEN:-}" ]; then
      wget -qO /install/.install-lock/source.tgz --header "Authorization: Bearer $GH_TOKEN" \
        "https://api.github.com/repos/$2/tarball/$1"
    else
      wget -qO /install/.install-lock/source.tgz "https://codeload.github.com/$2/tar.gz/$1"
    fi
    echo "Extracting update source..."
    tar -xzf /install/.install-lock/source.tgz -C /install --strip-components=1
  ' sh "$ref" "$repository"
  rm -f .install-lock/extra-ca.crt
  # The release this update downloaded finishes it with its own installer (#389): this one's steps are the previous
  # release's, which know neither the new release's migration stages nor its sandboxes. The lock, held on descriptor 9,
  # and the scratch folder with the previous Engine files pass to it; this run's exit cleanup does not run.
  GTMWORKS_UPDATE_DOWNLOADED=1 exec sh scripts/install.sh update "$ref"
elif [ "$operation" = sign-in ]; then
  shift
  sign_in "$@"
  return
elif [ "$operation" = company ]; then
  shift
  company "$@"
  return
elif [ "$operation" = install-owner ]; then
  shift
  install_owner "$@"
  return
elif [ "$operation" = addon ]; then
  # The updater's run of an Administrator's install or update of an Add-on (#1367, scripts/get.sh): its image built or
  # pulled and its container started, under this lock. Its last line is the version that runs. The database must already
  # carry this checkout's migrations, which only the full install applies (#1686).
  test -f .env.install || { echo 'Install first.' >&2; exit 1; }
  addon_migrations_applied "${2:-}" || exit 1
  complete_env "$PWD/.env.install"
  # The image this run starts, read under the lock (#3474): a person's update may have put other files in place since the
  # updater marked the row working, so the row names this one, and the updater writes its outcome for the one printed.
  if addon_known "${2:-}"; then
    addon_pinned=$(addon_image_tag "$2")
    addon_sql "/* installed addons */ update public.install_addons set pinned=nullif(:'pinned','') where addon=:'addon' and state='working';" \
      "$2" '' "$addon_pinned" > /dev/null || true
    echo "Pinned: $addon_pinned"
  fi
  addon_up "${2:-}"
  return
elif [ "$operation" = disks ]; then
  # After the server starts again (#507): its work disks are not mounted, so each Company's Engine and sandbox did not
  # start (their work volumes bind a folder that only a mounted disk has). The updater runs this every minute (the
  # gtmworks command's `updater`): each Company whose sandbox is stopped gets its disk mounted, then its Engine and its
  # sandbox started. A Company that runs is left as it is, and this lock keeps it from running during any other step.
  settle_half_made
  [ -n "$(work_sandbox_ref)" ] && disk_layout || return 0
  status=0
  for name in $(engine_names); do
    [ "$(docker inspect -f '{{.State.Running}}' "$(sandbox_container "$name")" 2> /dev/null)" = false ] || continue
    work_disk_up "$name" > /dev/null || [ $? -eq 4 ] || { status=1; continue; }
    docker start "$(engine_project "$name")" "$(sandbox_container "$name")" > /dev/null || status=1
    echo "The work disk of the Engine $name is mounted, and its Engine and sandbox started."
  done
  return "$status"
elif [ "$operation" = agents ]; then
  agents_update "${2:-}" "${3:-0}" || exit $?
  return
elif [ "$operation" = images ]; then
  # The updater's run of the downloads clean-up (#3064, prune_pulled_images), under this lock, after gtmworks.sh recorded
  # a pull of a moving tag: an update or a rollback holds the lock, so it never runs during one, and it never waits.
  prune_pulled_images
  return
elif [ "$operation" = engines ]; then
  # Every Engine's state, as `gtmworks status` reports it (scripts/get.sh), and every Company's work sandbox beside it:
  # the sandbox state comes from the host's Docker, which the web container does not hold. Non-zero when an Engine or a
  # sandbox does not answer, so `gtmworks status` names it.
  report_status=0
  report=$(compose exec -T web node scripts/company-list.mjs engines) || report_status=$?
  status=$report_status
  sandbox_report "$report" || status=1
  return "$status"
elif [ "$operation" != install ]; then
  echo 'Usage: sh scripts/install.sh [update [ref] | backup [directory] | restore <archive> | store name | store off | store list | store fetch <name> <archive> | store check <name> | company add --name <Company> [--owner <email>] [--memory <size>] [--cpus <number>] [--disk <size>] | company limits <Company> [--memory <size>] [--cpus <number>] [--disk <size>] | company link <Company> | company password-link <Company> --email <email> | company list | install-owner --email <email> | engines]' >&2; exit 1
fi
# The services' and the Engines' health checks ask often only while a container starts (`start_interval`, #4071), which
# Docker has from Engine 25 (its API 1.44); Compose makes no container with it on an older one. Said here, before anything
# is pulled or replaced, so an update leaves the release that serves running. One Docker does not answer goes on.
docker_api=$(docker version --format '{{.Server.APIVersion}}' 2> /dev/null) || docker_api=
case "$docker_api" in
  1.[0-9]|1.[0-3][0-9]|1.4[0-3])
    echo "gtmworks needs Docker Engine 25 or newer; this machine has $(docker version --format '{{.Server.Version}}' 2> /dev/null || echo 'an older one'). Update Docker (https://docs.docker.com/engine/install/), then run this again. No migration ran: a release that serves here still serves." >&2
    exit 1;;
esac
# A plain install run on an install the previous release made (its `hermes` container, previous_release_engine) would
# move it to this release as an update does, so it is refused the same way, before anything is pulled, migrated or
# replaced.
if [ "$operation" = install ] && previous_release_engine; then refuse_several_companies || exit 1; refuse_agents_on_company_profile || exit 1; refuse_moved_main_agent || exit 1; refuse_one_engine_update || exit 1; fi
if [ -n "$release_image" ]; then
  pull_unless_held "$release_image"
  release_files
fi
if [ ! -f .env.install ]; then
  docker run --rm -v "$PWD/lib:/code:ro" "$node_image" node /code/install-env.mjs generate > .env.install.tmp
  mv .env.install.tmp .env.install
fi
chmod 600 .env.install
# An install made before a value existed (the bundled Hermes key, ADR 0010) gains it here; nothing else changes.
complete_env "$PWD/.env.install"
echo 'Validating install configuration...'
docker run --rm --env-file "$(env_without_store .env.install)" -v "$PWD/lib:/code:ro" "$node_image" node /code/install-env.mjs validate complete
settle_half_made
# A broken gateway config stops here, before migrations or any container changes, while the old version still serves.
echo 'Checking gateway configuration...'
compose run --rm --no-deps gateway nginx -t
# The gateway's port held by another program stops an install here: Docker would refuse it only once the database had
# migrated and the Engines were up. A gateway that runs holds the port itself.
if [ "$operation" = install ] && [ -z "$(compose ps -q --status running gateway)" ]; then
  compose run --rm --no-deps --service-ports --entrypoint true gateway \
    || { echo 'gtmworks serves on 127.0.0.1:3000 of this machine, and Docker could not give it that port (its reason is above; most often another program listens there: sudo ss -ltnp names it). Free the port, then run this again. No migration ran.' >&2; exit 1; }
fi
if [ "$operation" = install ]; then
  compose up -d --wait db auth rest storage
  # A repeat install starts the database first, then refuses an old-profile install before any migration, exactly as an
  # update does (#1058). A fresh database has no Agents, so this reads zero.
  refuse_agents_on_company_profile || exit 1
  refuse_moved_main_agent || exit 1
fi
# The image every Company's work sandbox runs (#392, ADR 0059): pulled from the release's pin or built from this
# checkout, and recorded before anything can make a Company's sandbox. It comes before the migrations (#397), so an
# update whose image cannot be pulled stops with the schema as it was and the release it runs still serving.
# The sandbox image this update replaces (#2110) is read before the pull, for the clean-up at the end.
if [ "$operation" = update ]; then previous_sandbox_image=$(cat .work-sandbox-image 2> /dev/null || true); fi
work_sandbox_image || exit 1
agents_still_left || exit $?
backup_before_drop || exit 1
apply_migrations
if [ -z "$release_image" ]; then
  # Tests only (#406): CI's install jobs load the one image the `image` job built, under this compose file's own tag,
  # and set this so no job builds the app image again. GTMWORKS_IMAGE_PREBUILT is read here and in work_sandbox_image
  # only; a source install anywhere else builds its images, as it always has.
  if [ "${GTMWORKS_IMAGE_PREBUILT:-}" != true ]; then
    compose build web
  else
    # One line names the image this install runs, so the log says why no build ran (#411).
    echo 'Using the prebuilt web image (GTMWORKS_IMAGE_PREBUILT=true); not building it.'
  fi
  # Compose does not recreate a container when only a file it mounts changed. The gateway is recreated when it is not
  # running, when its compose definition differs from the one it runs (its config-hash label), or when its mounted files
  # differ from those it last started with (.install-gateway): a new config (the X-Real-IP the auth rate limit counts by,
  # issue #41) is the one that serves, and an unchanged gateway keeps running (issue #78). The worker reaches the
  # database through the gateway, so a running worker stops first and the app start below brings it back (or, should the
  # run fail before then, the exit does): it never meets a gateway that went away under it. A release install lets
  # compose recreate what its pinned files changed and reloads the gateway below.
  gateway_hash=$(compose config --hash gateway)
  gateway_hash=${gateway_hash##* }
  cksum scripts/install-nginx.conf scripts/install-gateway-real-ip.sh > .install-lock/gateway
  gateway=$(compose ps -q --status running gateway)
  worker=$(compose ps -q --status running worker)
  serving=
  if [ -n "$gateway" ]; then serving=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$gateway"); fi
  if [ -z "$serving" ] || [ "$serving" != "$gateway_hash" ] || ! cmp -s .install-lock/gateway .install-gateway; then
    if [ -n "$worker" ]; then worker_stopped=yes; note_stopped "$worker"; compose stop worker; fi
    compose up -d --no-deps --force-recreate --wait --wait-timeout 300 gateway
    mv .install-lock/gateway .install-gateway
  fi
fi
# Every Engine is made from the template before the app and the worker start, recreated when the release pins a new
# image, and left running otherwise, with its work sandbox (#4490). An update whose Engines or sandboxes do not all start
# puts the previous release's Engines back and stops before its app or worker is replaced (ADR 0023), and the exit handler
# removes this release's Engine files after its rollback.
agents_before=
if [ "$operation" = update ]; then agents_before=$(agents_state); fi
if [ "$operation" = update ] && [ -n "${GTMWORKS_AGENTS_FOLLOW:-}" ]; then
  # The pages alone (#4492): no Engine and no work sandbox is touched, and each Company whose Agents run another version
  # than this release's takes it by itself, once they have finished (agents_update).
  agents_release || exit 1
else
if [ -n "$engine_files" ]; then engine_files=rollback; fi
# The release's plugin revision and its mounted files' reach every Engine's file before its start, so a release that changes
# only the plugin (#1056) or a managed setting or start hook (#4499) recreates the Engine and Hermes loads it.
write_plugin_revisions || exit 1
if ! engines_up; then
  if [ "$operation" = update ]; then
    if restore_previous_engine; then
      # The release that serves again is the one the install records (#583).
      previous_release_recorded_again || echo 'The install could not record the previous release again: run the install command with its files.' >&2
      # Its files are back and its Engines run from them: the exit handler must not put them back again over the folders
      # those Engines mount (#1056).
      engine_files=
      echo 'An Engine or a work sandbox did not start, so this update stopped: the previous release keeps serving, with its own Engines again. Nothing of this release serves.' >&2
    else
      echo 'An Engine or a work sandbox did not start, and the previous release could not get its own Engines back: run the install command again.' >&2
    fi
  fi
  exit 1
fi
# Nothing is left of a move of one Company's Agents that was cut off: every Engine runs this release.
rm -f .engines/*/.env.before
# The per-profile copies the update took out are no longer needed: a rollback cannot follow this point.
for name in $(engine_names); do drop_engine_data_before "$name" || true; done
drop_stashed_profile_plugins || echo 'The old per-profile plugin copies could not all be removed: remove .gtmworks-plugin under each profile.' >&2
fi
# Every Engine started from this release's files, or none was to, and they stay whatever fails next.
engine_files=
if [ "$operation" = update ]; then say_agents "$agents_before"; fi
if [ "$operation" = update ] && [ -z "$release_image" ]; then
  # The database's API and Storage are given the install's keys before Auth signs with them (#4456), so no one's new token
  # is refused in between. A release's one `up` below recreates all three together.
  compose up -d --no-deps --wait --wait-timeout 300 rest storage
  # auth is recreated when its settings changed (password rules, session length) and must be healthy.
  compose up -d --no-deps --wait --wait-timeout 300 auth web worker
else
  # A release pins every service by digest: compose recreates each one the release changed and leaves the rest running.
  [ -n "${GTMWORKS_PAGES_SWITCH:-}" ] || compose up -d --wait --wait-timeout 300
fi
if [ -n "${GTMWORKS_PAGES_SWITCH:-}" ]; then
  # The app, the worker and the Plan board move while people and Agents work (#4495, ADR 0088): nothing else changed.
  . ./.gtmworks-switch/pages-switch.sh
  sw_side_by_side || exit $?
else
  remove_old_mailbox
  worker_stopped=no
  # Each Add-on the install has takes this run's version with it, the newest of its channel (#1367).
  addons_again
fi
# The app and the worker join every Engine's network once they exist, and again after every recreation.
[ -n "${GTMWORKS_PAGES_SWITCH:-}" ] || join_engine_networks
# The extraction replaced the gateway configuration in place; Nginx reads it again without dropping connections.
if [ "$operation" = update ] && [ -n "$release_image" ] && [ -z "${GTMWORKS_PAGES_SWITCH:-}" ]; then compose exec -T gateway nginx -s reload; fi
# The install's Engine record (#380, #378, ADR 0018): its address and key, the key encrypted with WEBHOOK_ENCRYPTION_KEY,
# kept in the database for the app and the worker to answer from. The installer passes the Engine's own address and key to
# this script alone; they are not in the app's or the worker's environment. A fresh install leaves one record waiting for
# first run's first Company; an install made by the release before this one adopts the Engine it already runs as its one
# Company's Engine (the record written and the Company naming it, in one transaction), so the Company keeps answering. An
# install this release made is left as it is.
ENGINE_ADDRESS="$engine_address" ENGINE_KEY="$(engine_key)" compose exec -T -e ENGINE_ADDRESS -e ENGINE_KEY web node scripts/install-engine.mjs
# Each address must answer 200. Right after the migrations PostgREST reloads its schema cache (and the gateway its
# configuration), and the app's health answers 503 meanwhile: the probes try again once a second, 60 tries in all, and
# fail naming the address and its last answer when 200 never comes. Each try waits 5 seconds at most for its answer.
# Every Company's Engine answers too, not only the first (#3079): the install is not reported ready, and an update does not
# record the release it runs, while the app answers and a Company's Engine is still starting. Each address has its own
# minute, so many Companies do not share the app's.
# Update now's progress (#3098): three checks, each one real work done: every address answers, the worker made its first
# pass, and the cutover applied.
report_stage check 0 3 checks
engine_healths=
for name in $(engine_names); do engine_healths="$engine_healths,'http://$(engine_project "$name"):8642/health'"; done
[ -n "$engine_healths" ] || engine_healths=",'$engine_address/health'"
compose exec -T web node -e "for(const url of ['http://gateway:8080/api/health','http://gateway:8080/sign-in'$engine_healths]) { let tries=60; for(;;) { let answer; try { answer=(await fetch(url,{signal:AbortSignal.timeout(5000)})).status; } catch(error) { answer=error.message; } if(answer===200) { console.log(url+' 200'); break; } if(--tries<=0) throw new Error(url+' returned '+answer); await new Promise(resolve=>setTimeout(resolve,1000)); } }" --input-type=module
report_stage check 1 3 checks
# The worker too (#3079): running is not working, so the install waits up to 90 seconds, since this worker started, for
# the line it logs after its Plan board mentions loop's first pass without an error (worker/index.mjs, #2807), which the
# image's boot proof waits for as well (scripts/ci-image.sh). Its errors meanwhile are tries: an Engine that just started
# may refuse one pass.
worker_ready() {
  worker=$(compose ps -q --status running worker) && [ -n "$worker" ] || return 1
  worker_started=$(docker inspect -f '{{.State.StartedAt}}' "$worker") || return 1
  docker logs --since "$worker_started" "$worker" 2>&1 | grep -qx 'worker: first pass finished (Plan board mentions)'
}
worker_wait=${GTMWORKS_WORKER_WAIT:-90}
worker_tries=$worker_wait
until worker_ready; do
  worker_tries=$((worker_tries - 1))
  [ "$worker_tries" -gt 0 ] || { echo "The worker finished no pass within $worker_wait seconds (its log: docker compose logs worker), so this install is not ready: run the install command again." >&2; exit 1; }
  sleep 1
done
echo 'worker: first pass finished'
report_stage check 2 3 checks
# The cutover (ADR 0023): the migrations the release this one replaced could not run against apply now that this release's
# app answers its health check and its worker runs in place of the previous one (the `up --wait` above fails unless it
# does). What the cutover removes only the previous release calls; this release's worker records through the first
# step's functions, which stay, so it needs no readiness of its own first. Until here a failed run left that release
# serving on the database it was built for; one that fails now leaves this release serving, and the install command
# applies them again.
apply_migrations cutover || { echo 'This release serves, but its cutover migrations did not apply: run the install command again.' >&2; exit 1; }
report_stage check 3 3 checks
# The gtmworks command (#437): a folder the one line made keeps get.sh as gtmworks.sh, and the release now running leaves
# the one its image carries. A command from before #437 never replaced itself, but its update runs this, so the update
# brings the new command too. The new file is moved over the old one, never written into it: the old one may be the
# script running this. A file that is not the installer is refused and the old copy kept; the release itself runs.
if [ -n "$release_image" ] && [ -f gtmworks.sh ]; then
  if docker run --rm "$release_image" cat /app/release-source/scripts/get.sh > gtmworks.sh.tmp 2> /dev/null \
    && [ "$(sed -n 2p gtmworks.sh.tmp)" = '# gtmworks get.sh: the one-line installer, and the gtmworks command it leaves behind (#51, #52).' ]; then
    chmod 755 gtmworks.sh.tmp
    mv gtmworks.sh.tmp gtmworks.sh
  else
    rm -f gtmworks.sh.tmp
    echo "The gtmworks command in $release_image is not the gtmworks installer: gtmworks.sh is kept." >&2
  fi
fi
if [ -n "$release_image" ]; then printf '%s\n' "$release_image" > .install-release; fi
# The work sandbox image this run made is recorded only now, with the install whole (#393, as before #393): a run that
# failed leaves the image an earlier run recorded, and the exit handler starts no build.
mv .install-lock/work-sandbox-image .work-sandbox-image
# So are the lines every Engine of this release has in its file (#4492): one whose file has others waits for it.
mv .install-lock/agents-release "$agents_release_file"
# And a restore whose start was cut off is finished by this run.
rm -f .install-restoring
drop_old_agents_releases
# Each Company's previous work folder, moved onto its work disk by this run, goes now that the run is whole (#507).
drop_moved_work_volumes
# Whether first run is still open, asked through the app's service role; it answers open or closed and nothing else. An
# update that is whole does not fail for want of the answer: only its last line needs it.
setup=$(compose exec -T web node -e "const key=process.env.SUPABASE_SERVICE_ROLE_KEY; const response=await fetch('http://gateway:8080/rest/v1/rpc/setup_is_open',{method:'POST',headers:{apikey:key,authorization:'Bearer '+key}}); if(!response.ok) throw new Error('setup_is_open returned '+response.status); console.log(await response.json()===true?'open':'closed');" --input-type=module) \
  || { [ "$operation" = update ] || exit 1; setup=closed; }
echo 'Each agent gets its own agent engine profile, with its own memory, once it moves there; until then it shares the company profile with the other agents on it. The agent that was the main agent of a company when the moves began keeps what its agents remembered before, even if another agent is made main later, and an agent moved to its own profile starts with an empty memory.'
# The last line: the one-time setup link while first run is open (issue #50), the sign-in address after.
docker run --rm --env-file "$(env_without_store .env.install)" -v "$PWD/lib:/code:ro" "$node_image" node /code/install-env.mjs ready "$setup"
exit 0
}
main "$@"
