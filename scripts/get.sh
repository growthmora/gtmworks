#!/bin/sh
# gtmworks get.sh: the one-line installer, and the gtmworks command it leaves behind (#51, #52).
#
#   curl -fsSL <this file's raw address on main> | sh                       (the line docs/install.md gives)
#   curl -fsSL <this file's raw address on main> | sh -s -- --version vX.Y.Z
#
# It downloads one release's two files (docker-compose.install.yml and install.sh, the GitHub Release assets of #49)
# into the install folder and runs that install.sh, which pulls the images by digest, applies the migrations from the
# image and starts gtmworks; nothing is built and no source is downloaded. It keeps the get.sh of the build it installs
# (the image carries it, #437) in the folder as gtmworks.sh and puts a `gtmworks` command in ~/.local/bin that runs it:
#   gtmworks status | update | backup | restore <archive> | install | sign-in claude
#   gtmworks backup-store [off] | gtmworks backups | gtmworks restore <name>  (backups kept outside this server, #5818)
#   gtmworks update-button on|off | gtmworks auto-update on|off | gtmworks updater (one run of the updater, #443)
#   gtmworks pages-switch on|off|back  (the pages of a main install move to each new build while people and Agents work, #4495)
#   gtmworks company add --name <Company> [--owner <email>] [--memory <size>] [--cpus <number>] [--disk <size>]
#   gtmworks company limits <Company> [--memory <size>] [--cpus <number>] [--disk <size>] | gtmworks company link <Company>
#   gtmworks company password-link <Company> --email <email>
#   gtmworks company list
#   gtmworks install-owner --email <email>  (hand the install to another Administrator, #2685)
#
# The latest stable release is the highest published vX.Y.Z that GitHub does not mark as a prerelease, the release the
# stable image tag follows. `--channel main` installs the newest main image instead: main publishes no GitHub Release, so
# its two files are written by scripts/release-assets.mjs from inside that image (Dockerfile, /app/release-source), for
# the digest just pulled and the work sandbox image pushed by the same run.
#
# Tests only: GTMWORKS_RELEASES replaces GitHub Releases with a base URL (file:// in CI) that holds releases.json (a list
# of {"tag_name": "vX.Y.Z"}) and <tag>/<file> for each release; GTMWORKS_GET replaces the address of main's get.sh;
# GTMWORKS_INSTALL_LOCK_WAIT shortens the seconds an update waits for the install lock after its installer met it held;
# GTMWORKS_UPDATE_QUIET_WAIT shortens the quiet hour an automatic update waits for, GTMWORKS_UPDATE_FALLBACK_WAIT the 24
# hours after which it runs at 04:00 instead, and GTMWORKS_UPDATE_FALLBACK_HOUR names that hour (#2889);
# GTMWORKS_BACKUP_NIGHTLY_HOUR names the hour of the nightly backup, 03 (#4493).
set +x
set -eu
# Read whole before anything runs: a pipe that breaks off, or a copy replaced on disk, cannot run half a script.
main() {
# The repository's owner on GitHub (#1217): lib/repository.json names it. This file runs alone from a pipe, so
# `node scripts/repository.mjs write` copies it into this line, and tests/repository.test.mjs fails while they differ.
repository_owner=growthmora
repository=$repository_owner/gtmworks
image=ghcr.io/$repository
marker='# gtmworks get.sh: the one-line installer, and the gtmworks command it leaves behind (#51, #52).'
releases=${GTMWORKS_RELEASES:-}
# The folder of the last install the line made on this machine, named when another folder finds its data.
owner_record=${XDG_STATE_HOME:-${HOME:-/nonexistent}/.local/state}/gtmworks/install-dir
# One update at a time on this machine: the folder the install record lives in, so two folders that share this machine's
# Docker project wait for each other. install.sh has a lock of its own for its run; this one covers the whole update.
update_lock=${owner_record%/*}/update.lock
install_lock_wait=${GTMWORKS_INSTALL_LOCK_WAIT:-60}
get_url=${GTMWORKS_GET:-https://raw.githubusercontent.com/$repository/main/scripts/get.sh}
line="curl -fsSL https://raw.githubusercontent.com/$repository/main/scripts/get.sh | sh"
# The helper image that reads a backup archive's settings and Engine keys, pinned by its index digest as the install's own
# service images are (#3186): no registry that answers for a tag decides what reads the install's secrets.
alpine_image=alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab

say() { printf '%s\n' "$*"; }
fail() { printf '%s\n' "$*" >&2; exit 1; }
usage() {
  cat >&2 <<USAGE
Usage:
  $line -s -- [--version vX.Y.Z | --channel stable | --channel main] [--dir <folder>]
  gtmworks status
  gtmworks update [--version vX.Y.Z | --version main@sha256:<digest> | --channel stable | --channel main] [--no-backup]
  gtmworks backup [directory]
  gtmworks backup-store     (name a bucket or a folder on another disk the backups go to; it asks for the address and the keys)
  gtmworks backup-store off (backups are archives on this server again; nothing is removed from the store)
  gtmworks backups          (the backups there are, with the moment, the release and the size of each)
  gtmworks restore <archive or name> [--version vX.Y.Z | --version main@sha256:<digest> [--yes] [--no-backup]]
  gtmworks sign-in claude --company <id-or-name>
  gtmworks install          (repair: the same as running the line again)
  gtmworks company add --name <Company> [--owner <email>] [--memory <size>] [--cpus <number>] [--disk <size>]
  gtmworks company limits <Company> [--memory <size>] [--cpus <number>] [--disk <size>]  (its work sandbox's memory, CPUs and disk)
  gtmworks company link <Company>  (a fresh first-Administrator link for a Company still waiting)
  gtmworks company password-link <Company> --email <email>  (a password link for its Administrator)
  gtmworks company list     (each Company, the state of its Engine and of its work sandbox)
  gtmworks install-owner --email <email>  (hand the install's ownership, Update now, Backup and the Engine dashboard, to another Administrator)
  gtmworks update-button on|off  (the Update now button Administrators see; on by default)
  gtmworks auto-update on|off    (install each newer version of this channel by itself; off by default; an automatic update waits for an hour with no one using gtmworks and no Agent working)
  gtmworks pages-switch on|off   (on the main channel with automatic updates on: the pages move to each newer version while people and Agents work; off by default)
  gtmworks pages-switch back     (the version before the last switch of the pages serves again, while it is kept beside the new one)
  gtmworks updater          (one run of the updater; its timer runs it every minute)
USAGE
  exit "${1:-2}"
}
wrong() { printf '%s\n' "$*" >&2; usage; }

# The words this run was given, as a person whose user it is not types them again (own_files).
given=$*
command_mode=no operation= archive= version= channel= dir= backup=yes yes=no provider= company= company_command=no setting= email= copy=
destination= restore_archive=
while [ $# -gt 0 ]; do
  case "$1" in
    --command) command_mode=yes;;
    --version|--channel|--dir|--company|--email) [ $# -ge 2 ] || wrong "$1 needs a value."
      case "$1" in --version) version=$2;; --channel) channel=$2;; --dir) dir=$2;; --company) company=$2;; --email) email=$2;; esac; shift;;
    --version=*) version=${1#*=};;
    --channel=*) channel=${1#*=};;
    --dir=*) dir=${1#*=};;
    --company=*) company=${1#*=};;
    --email=*) email=${1#*=};;
    --no-backup) backup=no;;
    --yes) yes=yes;;
    -h|--help|help) usage 0;;
    -*) wrong "Unknown option: $1";;
    *) if [ -z "$operation" ]; then
         operation=$1
         [ "$operation" != company ] || company_command=yes
       elif [ "$company_command" = yes ]; then break
       elif [ "$operation" = restore ] && [ -z "$archive" ]; then archive=$1
       elif [ "$operation" = backup ] && [ -z "$destination" ]; then destination=$1
       elif [ "$operation" = sign-in ] && [ -z "$provider" ]; then provider=$1
       elif { [ "$operation" = update-button ] || [ "$operation" = auto-update ] || [ "$operation" = pages-switch ] || [ "$operation" = backup-store ]; } && [ -z "$setting" ]; then setting=$1
       else wrong "Unexpected argument: $1"; fi;;
  esac
  shift
done
# The line installs; the gtmworks command does what it is told and nothing when told nothing.
if [ -z "$operation" ]; then [ "$command_mode" = no ] || usage; operation=install; fi
case "$operation" in install|update|backup|backup-store|backups|restore|status|company|sign-in|updater|update-button|auto-update|pages-switch|install-owner) ;; *) wrong "Unknown command: $operation";; esac
case "$operation" in update-button|auto-update) case "$setting" in on|off) ;; *) wrong "gtmworks $operation takes on or off.";; esac;;
  backup-store) case "$setting" in ''|off) ;; *) wrong 'gtmworks backup-store asks for the store; gtmworks backup-store off names none.';; esac;;
  pages-switch) case "$setting" in on|off|back) ;; *) wrong 'gtmworks pages-switch takes on, off or back.';; esac;; esac
if [ -n "$version" ] && ! printf '%s\n' "$version" | grep -Eqx 'v[0-9]+\.[0-9]+\.[0-9]+|main@sha256:[a-f0-9]{64}'; then
  wrong "--version takes a release version such as v1.2.3, not $version."
fi
# main@sha256:<digest> names a main build this install ran before, whose files it kept: the go-back of an update.
case "$version" in main@*) [ "$operation" = update ] || [ "$operation" = restore ] \
  || wrong "--version $version names a main build this install kept; it belongs to gtmworks update and gtmworks restore.";; esac
case "$channel" in ''|stable|main) ;; *) wrong "--channel is stable or main, not $channel.";; esac
[ -z "$version" ] || [ "$channel" != main ] || wrong '--version names a stable release; it cannot be combined with --channel main.'
# A go-back may skip its backup of the current data: the updater's, right after the update's own backup (#443).
[ "$backup" = yes ] || [ "$operation" = update ] || { [ "$operation" = restore ] && [ -n "$version" ]; } \
  || wrong '--no-backup belongs to gtmworks update and gtmworks restore --version.'
[ "$yes" = no ] || [ "$operation" = restore ] || wrong '--yes belongs to gtmworks restore.'
if [ "$operation" = sign-in ]; then
  [ "$provider" = claude ] || wrong "gtmworks sign-in signs in claude. Run: gtmworks sign-in claude --company <id-or-name>"
  [ -n "$company" ] || wrong 'gtmworks sign-in claude needs --company <id-or-name>.'
else
  [ -z "$company" ] || wrong "--company belongs to gtmworks sign-in."
fi
if [ "$operation" = install-owner ]; then
  [ -n "$email" ] || wrong 'gtmworks install-owner needs --email <email>: the address of the Administrator to hand the install to.'
else
  [ -z "$email" ] || wrong '--email belongs to gtmworks install-owner.'
fi
[ -z "$channel" ] || [ "$operation" = install ] || [ "$operation" = update ] || wrong "--channel belongs to the install and to gtmworks update."
case "$operation" in install|update|restore) ;; *) [ -z "$version" ] || wrong "--version does not apply to gtmworks $operation.";; esac
[ "$operation" != restore ] || [ -n "$archive" ] || wrong 'gtmworks restore needs the backup to restore: an archive, or a name gtmworks backups lists.'
if [ -z "$dir" ]; then
  [ -n "${HOME:-}" ] || fail 'HOME is not set: name the install folder with --dir <folder>.'
  dir=$HOME/gtmworks
fi
case "$dir" in /*) ;; *) dir=$PWD/$dir;; esac

# Every check here only reads: a machine that fails one is left exactly as it was.
check_prerequisites() {
  command -v docker > /dev/null 2>&1 || fail "gtmworks needs Docker, which is not installed on this machine. Install Docker Engine (https://docs.docker.com/engine/install/), then run this again. Nothing was changed."
  found=$(docker compose version --short 2> /dev/null) || found=
  found=${found#v}
  major=${found%%.*} rest=${found#*.}
  minor=${rest%%.*}
  case "$found" in
    *.*) case "$major$minor" in ''|*[!0-9]*) recent=no;;
           *) if [ "$major" -gt 2 ] || { [ "$major" -eq 2 ] && [ "$minor" -ge 20 ]; }; then recent=yes; else recent=no; fi;; esac;;
    *) recent=no;;
  esac
  [ "$recent" = yes ] || fail "gtmworks needs Docker Compose v2.20 or newer (the docker compose plugin); this machine has ${found:-none}. Install or update it (https://docs.docker.com/compose/install/linux/), then run this again. Nothing was changed."
  docker info > /dev/null 2>&1 || fail "Docker is installed, but this user cannot reach it. Start Docker, or add this user to the docker group (sudo usermod -aG docker \$USER) and sign in again, then run this again. Nothing was changed."
  command -v flock > /dev/null 2>&1 || fail "gtmworks needs flock to run one update at a time on this machine. It comes with util-linux, which nearly every Linux install has; install it (Debian and Ubuntu: apt install util-linux), then run this again. Nothing was changed."
}
# Held by flock from the ownership and compatibility checks through placing the release's files and recording the target:
# a second update on this machine stops here and changes nothing. flock drops the lock when this process ends, however it
# ends, so an update that was killed leaves no lock for the next one. Nothing is removed: every run opens the same file.
lock_update() {
  mkdir -p "${update_lock%/*}" 2> /dev/null \
    || fail "Could not make the folder for gtmworks's update lock (${update_lock%/*}): set HOME or XDG_STATE_HOME to a folder this user can write, then run this again. Nothing was changed."
  exec 9>"$update_lock"
  flock -n 9 && return
  echo "Another gtmworks update, or the nightly backup, is running on this machine: wait for it to finish, then run this again. Nothing was changed." >&2
  # The updater found the lock free and a person's own run took it since: its update waits for the next run (75), as one
  # that met the install lock does. It is no failed update.
  [ -z "${GTMWORKS_UPDATE_PROGRESS:-}" ] || exit 75
  exit 1
}
need_curl() {
  command -v curl > /dev/null 2>&1 || fail "gtmworks needs curl to download its release files. Install curl, then run this again. Nothing was changed."
}
quote() { printf "'%s'" "$(printf '%s' "$1" | sed "s/'/'\\\\''/g")"; }
compose() { docker compose --env-file .env.install -f docker-compose.install.yml "$@"; }
# The install script is read from its own file, never from this script's pipe.
run_installer() { sh ./install.sh "$@" < /dev/null; }
recorded() { sed -n '1{/^v[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*$/p;/^main$/p;}' "$dir/.gtmworks-version" 2> /dev/null || true; }
# The release an update is moving to, written before it changes the install's files and removed when it finishes or its
# migrations are confirmed rolled back: an update the machine stopped in the middle of is finished by gtmworks install.
pending() { sed -n '1{/^v[0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*$/p;/^main$/p;/^main@sha256:[a-f0-9]\{64\}$/p;}' "$dir/.gtmworks-pending" 2> /dev/null || true; }
record_target() {
  case "$1" in main@*) echo main;; *) printf '%s\n' "$1";; esac > .gtmworks-version
  drop_pending
  rm -f "$way_back_file"
}
# The way back from an update that ran its migrations and did not come up: what it copied before it, the release from
# before and when the copy was taken, a line each, until the install is whole. A version that cannot serve is not repaired
# by gtmworks install, which runs that same version again, and that was all its owner was told. A backup of the store it names
# stays there: install.sh store_needed reads line 1.
way_back_file=.gtmworks-way-back
keep_way_back() {
  if [ -n "$back" ] && [ -n "$archive" ]; then printf '%s\n' "$archive" "$back" "$backup_at" > "$way_back_file"
  elif [ -n "$back" ] && [ -n "$copy" ]; then printf '%s\n' "$copy" "$back" "$copy_at" > "$way_back_file"; fi
}
way_back() {
  wb_kept=$(sed -n 1p "$dir/$way_back_file" 2> /dev/null || true)
  { [ -n "$wb_kept" ] && [ -f "$wb_kept" ]; } || names_store_backup "$wb_kept" || return 0
  wb_release=$(sed -n 2p "$dir/$way_back_file")
  printf 'If that does not bring it up, go back to gtmworks %s, with what was there at %s: gtmworks restore %s --version %s' \
    "$wb_release" "$(moment "$(sed -n 3p "$dir/$way_back_file")")" "$(quote "$wb_kept")" "$wb_release"
}
say_way_back() {
  wb_line=$(way_back)
  [ -z "$wb_line" ] || say "$wb_line"
}
drop_pending() { rm -f .gtmworks-pending; rm -rf .gtmworks-pending.d; }
# The target's two files are saved before the run is recorded as pending, so an update or a first install the machine
# stopped in is finished from them (a main build pinned by its digest), whichever of the install's own files were
# swapped already. $1 is the target it records, $2 the folder holding that target's two files.
save_pending() {
  drop_pending
  rm -rf .gtmworks-pending.tmp.d
  mkdir .gtmworks-pending.tmp.d
  cp "$2/install.sh" "$2/docker-compose.install.yml" .gtmworks-pending.tmp.d/
  mv .gtmworks-pending.tmp.d .gtmworks-pending.d
  printf '%s\n' "$1" > .gtmworks-pending.tmp
  mv .gtmworks-pending.tmp .gtmworks-pending
}
# The data volume's creation time, kept in the folder whose .env.install holds the data's keys: Docker makes the volume
# anew when another install starts over, so a folder whose mark differs holds keys for data that is gone.
data_created() { docker volume inspect -f '{{.CreatedAt}}' gtmworks-install_database 2> /dev/null; }
own_data() {
  mkdir -p "${owner_record%/*}" && printf '%s\n' "$dir" > "$owner_record" || true
  created=$(data_created) && printf '%s\n' "$created" > "$dir/.gtmworks-data" || rm -f "$dir/.gtmworks-data"
}
# This folder is about to make the data anew: it is recorded as the maker before the volumes exist.
claim_data() {
  rm -f "$dir/.gtmworks-data"
  mkdir -p "${owner_record%/*}" && printf '%s\n' "$dir" > "$owner_record" || true
}
# None when the database has no migration table yet: a first install that stopped before its first migration. The Plan
# board Add-on's own migrations count as the install's, as plan-board/<name> (#1790): its schema is the install's too. $1
# names another database than the install's own: a copy being put back (#4493).
database_migrations() {
  printf '%s\n' "select to_regclass('gtmworks_install.schema_migrations') is not null as present \\gset" '\if :present' \
    'select name from gtmworks_install.schema_migrations order by name;' '\endif' \
    "select to_regclass('plan_board.migrations') is not null as addon \\gset" '\if :addon' \
    "select 'plan-board/'||name from plan_board.migrations order by name;" '\endif' \
    | compose exec -T db psql -X -U postgres -d "${1:-postgres}" -At -v ON_ERROR_STOP=1
}
# The migrations this folder's data has applied, read before a repair changes anything: none when there is no data
# volume, and the database is started alone when it is not running.
data_migrations() {
  docker volume inspect gtmworks-install_database > /dev/null 2>&1 || return 0
  if database_migrations 2> /dev/null; then return 0; fi
  compose up -d --wait db > /dev/null 2>&1 || return 1
  database_migrations
}
# Each name the database has applied that the image does not carry, one per line.
missing_from() {
  printf '%s\n' "$2" | while IFS= read -r name; do
    [ -z "$name" ] || printf '%s\n' "$1" | grep -Fqx -- "$name" || printf '%s\n' "$name"
  done
}
carried_by() { docker run --rm "$1" ls /app/install/supabase/migrations; }
# Every migration gtmworks $release_ref carries for the data in $1: its own, and, when the data applied one of them, the
# Plan board Add-on's own from the target release's compose file $2 (#1790). A release from before #1546 carries no
# Add-on: it carries none of its migrations.
carried_for() {
  carried_by "$release_ref" || return 1
  printf '%s\n' "$1" | grep -q '^plan-board/' || return 0
  addon_image=$(sed -n '/^  plan-board:$/,/^  [^ ]/s/^    image: //p' "$2" | head -n 1)
  [ -n "$addon_image" ] || return 0
  addon_carried=$(docker run --rm "$addon_image" ls /addon/migrations) || return 1
  printf '%s\n' "$addon_carried" | sed 's#^#plan-board/#' | grep . || true
}
# Older than the data: the database holds a migration the release does not carry, so a later release migrated it. That
# release's schema is not one the target was built for; going back takes a backup made before it. $1 names the release
# (release_ref), $2 holds the applied migrations, $3 is the target's compose file (with the Plan board Add-on's image).
refuse_older() {
  carried=$(carried_for "$2" "$3") || fail "Could not read the migrations of $release_ref. Nothing was changed."
  # What a switch of the pages applied before it went back to this very release (#4495): its changes are staged, so this
  # release runs on them (ADR 0023).
  [ "$(sed -n 1p "$dir/$ahead_file" 2> /dev/null)" != "$release_ref" ] || carried="$carried
$(sed 1d "$dir/$ahead_file")"
  missing=$(missing_from "$carried" "$2" | tr '\n' ' ')
  [ -z "$missing" ] || fail "gtmworks $1 is older than the data in $dir: a later release applied migrations that $1 does not carry (${missing% }). Nothing was changed. To go back to $1, restore a backup made with it: gtmworks restore <archive> --version $1"
}
# One machine runs one gtmworks install: every install's containers and volumes are named gtmworks-install, so an install
# in another folder would take over this one's. Read before anything changes.
check_project_owner() {
  owners=$(docker ps -a --filter label=com.docker.compose.project=gtmworks-install \
    --format '{{.Label "com.docker.compose.project.working_dir"}}') || fail "Could not list Docker's containers. Nothing was changed."
  here=$dir physical=$dir
  if [ -d "$dir" ]; then here=$(cd "$dir" && pwd -L) physical=$(cd "$dir" && pwd -P); fi
  other=$(printf '%s\n' "$owners" | while IFS= read -r owner; do
    [ -z "$owner" ] || [ "$owner" = "$here" ] || [ "$owner" = "$physical" ] || { printf '%s\n' "$owner"; break; }
  done)
  [ -z "$other" ] || fail "gtmworks already runs from $other on this machine, and one machine runs one gtmworks install (its containers and volumes are all named gtmworks-install). Use that install, or remove it there first. Nothing was changed."
  # Stopped containers can be gone (compose down) while the data stays in its volumes, whose keys are in the
  # .env.install of the folder that made them. A folder with an .env.install is that one when its mark names the volume's
  # creation time, or, with no mark (an install from before the mark), when no other folder is recorded as the maker.
  if created=$(data_created); then
    made_by=$(sed -n 1p "$owner_record" 2> /dev/null || true)
    mine=no
    if [ ! -f "$dir/.env.install" ]; then :
    elif [ -f "$dir/.gtmworks-data" ]; then [ "$(sed -n 1p "$dir/.gtmworks-data")" != "$created" ] || mine=yes
    elif [ -z "$made_by" ] || [ "$made_by" = "$dir" ]; then mine=yes; fi
    [ "$made_by" != "$dir" ] || made_by=
    [ "$mine" = yes ] || fail "Docker on this machine already holds gtmworks data (the volume gtmworks-install_database)${made_by:+, made by the install in $made_by}, and its keys are in that install's .env.install, not in $dir. Use that install${made_by:+: run the line again with --dir $made_by}. To start over without that data, back it up and remove its volumes first. Nothing was changed."
  fi
}

stage=
elig_dir=
restore_marker=
# What a copy of the database being put back stopped for its last step (restore_database): it runs again, on the database
# from before, however that step is cut off.
copy_stopped=
# Whether this update moves the pages alone (#4492): the updater says so when Agents work (GTMWORKS_PAGES_ALONE),
# and update_to when the release allows it.
pages_alone=${GTMWORKS_PAGES_ALONE:-}
resume_stopped() {
  [ -n "$copy_stopped" ] || return 0
  echo 'alter database postgres allow_connections true;' | admin_sql template1 > /dev/null 2>&1 || true
  # shellcheck disable=SC2086 # one container ID per word
  docker start $copy_stopped > /dev/null || echo 'Not everything started again: run gtmworks install.' >&2
}
cleanup() { status=$?; trap - EXIT; resume_stopped; drop_fetched; [ -z "$stage" ] || rm -rf "$stage"; [ -z "$elig_dir" ] || rm -rf "$elig_dir"; [ -z "$restore_marker" ] || rm -f "$restore_marker"; exit "$status"; }
trap cleanup EXIT
trap 'exit 1' HUP INT TERM
new_stage() { stage=$(mktemp -d "$dir/.gtmworks-download.XXXXXX"); }

fetch() {
  curl -fsSL --retry 3 -o "$2" "$1" && return
  # 22 is an answer that refuses: the internet is there, and the one thing a person can have wrong is the version.
  [ $? -ne 22 ] || fail "Could not download $1: the server refused it, as the line above says. A 404 is a version that does not exist; the ones that do are at https://github.com/$repository/releases"
  fail "Could not download $1. Check this machine's internet access, then run this again."
}
tag_names() { printf '%s\n' "$1" | tr ',' '\n' | grep '"tag_name"[[:space:]]*:' || true; }
# The tag names of the releases GitHub does not mark as a prerelease: the rule of --exclude-pre-releases in the release
# workflow that moves stable and latest, so a vX.Y.Z release marked prerelease is never installed or updated to. A
# release's fields come over several lines, so its object is read whole; a body that names fields is still one string.
stable_tags() {
  printf '%s\n' "$1" | sed 's/[{}]/\n&\n/g' | awk '
    /"tag_name"[[:space:]]*:/ && tag == "" { tag = $0 }
    /"prerelease"[[:space:]]*:[[:space:]]*true/ { pre = 1 }
    /^\}[,]*$/ { if (tag != "" && !pre) print tag; tag = ""; pre = 0 }
  '
}
latest_release() {
  # GitHub lists 100 releases a page: every page is read, up to one with fewer.
  page=1 list=
  while :; do
    if [ -n "$releases" ]; then list_url=$releases/releases.json; else list_url="https://api.github.com/repos/$repository/releases?per_page=100&page=$page"; fi
    one=$(curl -fsSL --retry 3 "$list_url") || fail "Could not read the list of gtmworks releases ($list_url). Name one with --version vX.Y.Z, or try again later."
    list="$list
$one"
    [ -z "$releases" ] && [ "$(tag_names "$one" | wc -l)" -ge 100 ] || break
    page=$((page + 1))
  done
  latest=$(stable_tags "$list" \
    | sed -n 's/.*"tag_name"[[:space:]]*:[[:space:]]*"v\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)".*/\1/p' \
    | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1)
  [ -n "$latest" ] || fail "No gtmworks release is published yet ($list_url). Use --channel main for the newest main build."
  printf 'v%s\n' "$latest"
}
# Both files of one release, checked against each other: install.sh names one image by digest, and the compose file
# runs that image. Sets release_ref.
check_assets() {
  [ "$(grep -c '^release_image=' "$1/install.sh" || true)" = 1 ] || fail "The downloaded install.sh is not a gtmworks release install script."
  release_ref=$(sed -n 's/^release_image=//p' "$1/install.sh")
  case "$release_ref" in *@sha256:*) ;; *) fail "The downloaded install.sh names no image by digest: $release_ref";; esac
  grep -qF "image: $release_ref" "$1/docker-compose.install.yml" \
    || fail "The downloaded docker-compose.install.yml is not from the release of $release_ref."
}
# The newest main build, from the repository's own image path (#1222: the move to the organization is done, #1218, so no
# other owner's path is read). Sets main_image, the path it pulled from, and digest.
main_build() {
  main_image=$image
  say "Pulling the newest main build: $main_image:main"
  pull_moving "$main_image:main"
  digest=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$main_image:main" \
    | sed -n "s#^$main_image@\(sha256:[a-f0-9]\{64\}\)\$#\1#p" | head -n 1)
  [ -n "$digest" ] || fail "Could not read the digest of $main_image:main."
}
# A pull of a tag that moves (main, or stable), with docker pull's own options before the reference (#3064). Once the tag
# moves on, Docker can keep the image with neither a tag nor a digest (the containerd image store does), so no name finds
# it again: the exact ID the pull brought is read at once, while the tag still names it, and written to the install's
# .gtmworks-pulled for install.sh's clean-up (prune_pulled_images), with .gtmworks-pulled-new telling the updater to run
# it. Only an ID Docker did not hold before the pull is this install's: one it held already, or a pull whose images
# could not be listed first, is never written, so an image the owner pulled is never taken for gtmworks's download.
pull_moving() {
  pm_listed=yes
  pm_before=$(docker image ls --all --quiet --no-trunc 2> /dev/null) || pm_listed=no
  docker pull "$@" || return
  eval "pm_ref=\${$#}"
  pm_id=$(docker image inspect --format '{{.Id}}' "$pm_ref" 2> /dev/null) || return 0
  printf '%s\n' "$pm_id" | grep -Eqx 'sha256:[a-f0-9]{64}' && [ "$pm_listed" = yes ] && [ -d "$dir" ] || return 0
  ! printf '%s\n' "$pm_before" | grep -qxF "$pm_id" || return 0
  # The mark first, then the ID, under the list's lock: no ID is ever written without the mark that has it looked at, and
  # a clean-up holding the lock is waited for, never skipped, so no download goes unrecorded.
  ( umask 077; flock 5 && : > "$dir/.gtmworks-pulled-new" && printf '%s\n' "$pm_id" >> "$dir/.gtmworks-pulled" ) 5>> "$dir/.gtmworks-pulled.lock" || true
}
# The digest a tag names now, read from the registry without downloading the image (#3064), or nothing when it cannot be
# read (no buildx on the machine, or a registry that does not answer it): Docker records the same digest for a pull.
tag_digest() {
  docker buildx imagetools inspect "$1" 2> /dev/null \
    | sed -n 's/^Digest:[[:space:]]*\(sha256:[a-f0-9]\{64\}\)[[:space:]]*$/\1/p' | head -n 1
}
# Whether $1 names a main build by its digest, under any owner's image path: an install made before the move (#1218)
# records the owner it was installed from.
main_ref() { case "$1" in ghcr.io/*/gtmworks:main@sha256:*) return 0;; esac; return 1; }
# When a main build was made, to the second, as the image Docker holds records it (ref is path:main@digest), or nothing
# when it cannot be read.
built_at() {
  docker image inspect --format '{{.Created}}' "${1%%:main@*}@${1##*@}" 2> /dev/null \
    | sed -n '1s/^\([0-9][0-9-]*T[0-9][0-9:]*\).*/\1/p' | tr -cd 0-9
}
# Whether the main build $1 is not newer than the main build this install runs ($running): an install on main never
# moves back, whichever path it read (#1217). Either build's time unread, it is taken as newer, as before #1217.
not_newer() {
  main_ref "$running" && [ "$1" != "$running" ] || return 1
  ours=$(built_at "$running") theirs=$(built_at "$1")
  [ -n "$ours" ] && [ -n "$theirs" ] && [ "$theirs" -le "$ours" ]
}
download_release() {
  case "$1" in main@sha256:*)
    kept=$dir/.gtmworks-main/${1#main@sha256:}
    [ -f "$kept/install.sh" ] && [ -f "$kept/docker-compose.install.yml" ] \
      || fail "The files of the main build ${1#main@} are not kept in $dir, so it cannot be named. Nothing was changed."
    cp "$kept/install.sh" "$kept/docker-compose.install.yml" "$2/"
    check_assets "$2"
    [ "${release_ref##*@}" = "${1#main@}" ] || fail "The kept files in $kept are not those of ${1#main@}. Nothing was changed."
    return;;
  esac
  if [ "$1" = main ]; then
    main_build
    ref=$main_image:main@$digest
    # The main image names the work sandbox image of its own commit's source (#392, #4490, ADR 0059), by tag and digest,
    # so its install script pins that one and never one the tag was moved to since.
    docker run --rm --user "$(id -u):$(id -g)" -v "$2:/out" -w /app/release-source "$ref" \
      node scripts/release-assets.mjs "$ref" /out \
      || fail "The main build $ref cannot write its install files (it predates the main channel). Install a release instead."
  else
    base=${releases:-https://github.com/$repository/releases/download}
    for file in docker-compose.install.yml install.sh; do fetch "$base/$1/$file" "$2/$file"; done
  fi
  check_assets "$2"
}
place_release() { mv "$1/docker-compose.install.yml" docker-compose.install.yml; mv "$1/install.sh" install.sh; drop_gone_addons; }
# The container of an Add-on the release whose files the install holds has no service for (#1672): a release from before
# #1546 runs none, its installer knows none, and compose removes no container of a service its file lacks, so the Add-on
# would keep running on the install network with its gate key and its database password, with nothing routing to it.
# Removed here, once those files are in place; its schema, its data and its row in public.install_addons stay in the
# database, so a release that has it starts it again on the same boards (install.sh addons_again).
drop_gone_addons() {
  for addon in plan-board; do
    # Only a whole compose file is judged, never one read while a person's copy writes it: one that names the app and
    # ends with its volumes, which follow every service (#2998's review).
    { grep -q '^  web:$' docker-compose.install.yml && grep -q '^volumes:$' docker-compose.install.yml; } || return 0
    ! grep -q "^  $addon:\$" docker-compose.install.yml || continue
    gone=$(docker ps -aq --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$addon") \
      || { say "Could not list the $addon Add-on's container, which this release does not run: remove it with docker rm -f." >&2; continue; }
    [ -n "$gone" ] || continue
    # shellcheck disable=SC2086 # one container ID per word
    if docker rm -f $gone > /dev/null; then
      say "This release has no $addon Add-on: its container is removed; its schema, its data and its row are kept for a release that has it."
    else
      say "Could not remove the $addon Add-on's container, which this release does not run: remove it with docker rm -f $gone" >&2
    fi
  done
}
in_install() {
  [ -f "$dir/.env.install" ] && [ -f "$dir/install.sh" ] && [ -f "$dir/docker-compose.install.yml" ] \
    || fail "There is no gtmworks install in $dir. Install it with: $line"
  own_files
  cd "$dir"
}
# The install is one user's: whoever ran its first install, which made .install.lock, a file nothing removes. A command
# run as anyone else, root with sudo above all, leaves files that user cannot read: the command itself ends well, and from
# then on the updater and the nightly backup stop without a word. So another user is refused before anything changes, and
# an install that holds such files already is given them back, by the updater's next run at the latest. What a Company's
# work disk holds is never touched: its files are its sandbox's.
own_files() {
  owner=$(stat -c %u "$dir/.install.lock" 2> /dev/null) && [ -n "$owner" ] || return 0
  if [ "$(id -u)" != "$owner" ]; then
    owner_name=$(id -nu "$owner" 2> /dev/null) || owner_name=$owner
    case "$given" in "--command --dir "*) again=${given#--command --dir "$dir"};; *) again=" $operation";; esac
    fail "The gtmworks install in $dir belongs to $owner_name, and this command was run as $(id -nu 2> /dev/null || id -u). It would leave files that $owner_name cannot read, and gtmworks would stop updating and backing itself up. Nothing was changed. Run it as $owner_name: sudo -iu $owner_name gtmworks$again"
  fi
  stat -c %u "$dir" "$dir"/* "$dir"/.[!.]* "$dir"/scripts/* "$dir"/backups/* "$dir"/.engines/*/.env "$dir"/.engines/.release 2> /dev/null \
    | grep -qvx "$owner" || return 0
  docker run --rm -v "$dir:/install" "$alpine_image" find /install -xdev \( -path '/install/.work-disks/*/fs' -o -path /install/.install-lock \) -prune \
    -o ! -user "$owner" -exec chown -h "$owner:$(id -g)" {} + \
    || fail "Some files of the gtmworks install in $dir belong to another user, as a command run with sudo leaves them, and they could not be given back (see above)."
  say "Some files of the install in $dir belonged to another user, as a command run with sudo leaves them: they are $(id -nu 2> /dev/null || id -u)'s again."
}
# The files gtmworks itself names in a backups folder (#1115), newest first: $2-<UTC date>T<UTC time>Z-<pid>.$3. A file
# the owner put there, or another program named, never matches, so pruning never touches it.
dated_files() {
  for one in "$1/$2"-*."$3"; do
    [ -f "$one" ] || continue
    name=${one##*/}
    case "$name" in
      "$2"-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z-[0-9]*."$3") ;;
      *) continue;;
    esac
    # The digits after Z- are the process id gtmworks wrote, and the whole suffix must be digits: a renamed copy such as
    # gtmworks-20200101T120000Z-123-manual.tgz is the owner's, not ours.
    pid=${name#"$2"-????????T??????Z-}
    pid=${pid%."$3"}
    case "$pid" in ''|*[!0-9]*) continue;; esac
    printf '%s\n' "$name"
  done | sort -r
}
# The full backups, and the copies of the database alone (#4493): two kinds, so a copy is never counted, kept or read as a
# full backup.
backup_archives() { dated_files "$1" gtmworks tgz; }
database_copies() { dated_files "$1" database dump; }
# A retention number from the install's own settings (.env.install), with its default when the install names none (#1115).
backup_number() {
  value=$(sed -n "s/^$1=//p" "$dir/.env.install" 2> /dev/null | tail -n 1)
  case "$value" in
    '') printf '%s\n' "$2";;
    *[!0-9]*) printf 'The setting %s in %s is not a whole number, so gtmworks uses %s.\n' "$1" "$dir/.env.install" "$2" >&2
      printf '%s\n' "$2";;
    *) printf '%s\n' "$value";;
  esac
}
# The newest $GTMWORKS_BACKUP_KEEP archives gtmworks named (default 3) are kept in the install's backups folder, and the
# rest go, whatever the free space (#1115, #3676): on a disk other services share, archives kept until the disk is short
# fill it for all of them. Each name after the folder is an archive that is never removed (the one a restore names, the
# one just made). The count is at least 1, so the newest archive always stays.
prune_backups() { prune_dated backup_archives "$@"; }
# The copies of the database go by the same number, counted apart (#4493).
prune_copies() { prune_dated database_copies "$@"; }
prune_dated() {
  lister=$1 backups=$2; shift 2
  archives=$("$lister" "$backups")
  [ -n "$archives" ] || return 0
  count=$(backup_number GTMWORKS_BACKUP_KEEP 3)
  [ "$count" -ge 1 ] || { printf 'The setting GTMWORKS_BACKUP_KEEP in %s keeps no archive, so gtmworks keeps 1.\n' "$dir/.env.install" >&2; count=1; }
  keep=$(printf '%s\n' "$archives" | head -n "$count")
  for protected in "$@"; do
    [ -z "$protected" ] || keep="$keep
${protected##*/}"
  done
  printf '%s\n' "$archives" | while IFS= read -r name; do
    if printf '%s\n' "$keep" | grep -Fqx -- "$name"; then continue; fi
    rm -f -- "$backups/$name" || printf 'Could not remove the old backup %s.\n' "$backups/$name" >&2
  done
}
# The bytes free on the filesystem of $1.
backup_free_bytes() { df -Pk "$1" 2> /dev/null | awk 'NR==2 { print $4 * 1024 }'; }
backup_space_readable() { case "$1" in ''|*[!0-9]*) return 1;; esac; }
# The megabytes left on this folder's disk, or on the one Docker keeps the database on, with its folder, where they are few:
# a new version takes about 2 GB as it comes in, and 1 GB always stays for gtmworks itself (backup_spare).
disk_short() {
  for place in "$dir" "$(docker info --format '{{.DockerRootDir}}' 2> /dev/null || true)"; do
    case "$place" in /*) ;; *) continue;; esac
    disk_free=$(backup_free_bytes "$place")
    backup_space_readable "$disk_free" || continue
    disk_free=$((disk_free / 1048576))
    [ "$disk_free" -lt 3072 ] || continue
    printf '%s %s\n' "$disk_free" "$place"
    return
  done
}
# Before a backup is written (#1115): the archive about to be made is the size of the last one, and the old one stays
# while it is written, so twice its size must be free. When it is not, old archives are pruned first; when that is still
# not enough the update stops here, before the backup or any change.
check_backup_space() {
  [ -d "$dir/backups" ] || return 0
  last=$(backup_archives "$dir/backups" | head -n 1)
  [ -n "$last" ] || return 0
  size=$(wc -c < "$dir/backups/$last" 2> /dev/null) || return 0
  need=$((size * 2))
  free_backups=$(backup_free_bytes "$dir/backups")
  free_stage=$(backup_free_bytes "$dir")
  if ! backup_space_readable "$free_backups" || ! backup_space_readable "$free_stage"; then
    printf 'Could not read the free space in %s, so this backup skips the space check.\n' "$dir" >&2
    return 0
  fi
  if [ "$free_backups" -ge "$need" ] && [ "$free_stage" -ge "$need" ]; then return 0; fi
  prune_backups "$dir/backups" "$restore_archive"
  free_backups=$(backup_free_bytes "$dir/backups")
  free_stage=$(backup_free_bytes "$dir")
  if ! backup_space_readable "$free_backups" || ! backup_space_readable "$free_stage"; then
    printf 'Could not read the free space in %s, so this backup skips the space check.\n' "$dir" >&2
    return 0
  fi
  [ "$free_backups" -ge "$need" ] && [ "$free_stage" -ge "$need" ] \
    || fail "Not enough free space in $dir/backups for the backup: it needs about $need bytes (twice the last archive's $size) there and in $dir, where it is written before it moves. $free_backups bytes are free in $dir/backups and $free_stage in $dir. Move backups off this machine or free space, then run this again. Nothing was changed."
}
# The full backup of an update, a go-back or a night, into $archive_made: an archive here, or, on an install that names a
# store, its name there (#5819). The store's takes no room for an archive on this server; the installer asks for what its
# own copy of the last changes takes.
take_backup() {
  to_store=$(backup_store)
  if [ -n "$to_store" ]; then set --; else check_backup_space; set -- "$dir/backups"; fi
  # It returns 75 when the installer could not take its lock (#1596), and 1 for any other failure.
  run_installer backup "$@" > "$stage/backup.log" 2>&1 || { status=$?; cat "$stage/backup.log" >&2; [ "$status" -eq 75 ] || status=1; return "$status"; }
  grep -v '^Backup: ' "$stage/backup.log" || true
  archive_made=$(sed -n 's/^Backup: //p' "$stage/backup.log" | tail -n 1)
  if [ -n "$to_store" ]; then
    names_store_backup "$archive_made" || { echo "The backup named nothing it left in the store." >&2; return 1; }
  else
    [ -f "$archive_made" ] || { echo "The backup wrote no archive." >&2; return 1; }
    # Only after a backup that wrote its archive (#3676): a failed one removes nothing.
    prune_backups "$dir/backups" "$archive_made" "$restore_archive"
  fi
  clear_leftovers
  forget_backup_failure
}
# The backup store this install names (#5818, ADR 0116), empty when its backups are archives here. The installer reads and
# writes it; the newest backup it made there, and when, are in $store_record.
backup_store() { sed -n 's/^GTMWORKS_BACKUP_STORE=//p' "$dir/.env.install" 2> /dev/null | tail -n 1; }
store_record=.gtmworks-store-backup
# The nightly backup and one by hand go to the store when there is one, and leave no archive here.
take_store_backup() {
  run_installer backup || return $?
  clear_leftovers
  forget_backup_failure
}
# How many good nightly backups the store took since it was named (install.sh store_save begins again). Once they are seven,
# the archives gtmworks made in backups/ are removed (#5819): the store has its own for every night of a week by then. Only
# names gtmworks gives go; a person's own file, a copy of the database and what was written since a backup stay.
store_nights=.gtmworks-store-nights
count_store_night() {
  nights=$(sed -n '1{/^[0-9]\{1,6\}$/p;}' "$dir/$store_nights" 2> /dev/null || true)
  nights=$((${nights:-0} + 1))
  printf '%s\n' "$nights" > "$dir/$store_nights" || return 0
  [ "$nights" -ge 7 ] || return 0
  { backup_archives "$dir/backups"; dated_files "$dir/backups" gtmworks tgz.failed-check; } | while IFS= read -r name; do
    [ -n "$name" ] || continue
    if rm -f -- "$dir/backups/$name"; then say "The store holds a week of nightly backups, so this archive on the server is removed: $dir/backups/$name"
    else printf 'Could not remove the old backup %s.\n' "$dir/backups/$name" >&2; fi
  done
}
# The newest full backup there is, by name: the store's own on an install that names one, whatever archives are still here
# (#5819), and else the newest in $1. When it was finished is last_full_backup.
last_backup_name() {
  if [ -n "$(backup_store)" ]; then sed -n '1s/ .*//p' "$dir/$store_record" 2> /dev/null || true
  else backup_archives "$1" | head -n 1; fi
}
# What runs that were cut off left (the server restarted, or the run was killed), once it is a day old and so no run's any
# more: the folders a release was downloaded to and a copy of the database that was never finished. And the two files kept
# of each main build this install ran, for its go-back (update_to): two weeks of them, which is longer than any archive
# here lasts, as a main install takes many builds a day and nothing else ever removed one.
clear_leftovers() {
  find "$dir" -maxdepth 1 \( -name '.gtmworks-download.??????' -o -name '.gtmworks-eligibility.??????' \) -mmin +1440 -exec rm -rf {} + 2> /dev/null || true
  find "$dir/backups" -maxdepth 1 -type f \( -name 'database-????????T??????Z-*.dump.part' -o -name 'from-store-gtmworks-*.tgz.part' \) -mmin +1440 -exec rm -f {} + 2> /dev/null || true
  find "$dir/.gtmworks-main" -mindepth 1 -maxdepth 1 -type d ! -name "$(sed -n 's/.*@sha256://p' "$dir/.install-release" 2> /dev/null | grep . || echo none)" \
    -mtime +14 -exec rm -rf {} + 2> /dev/null || true
}
# The database saved into the new file $1, which only the install's owner on the host can read, then read back whole:
# pg_restore writes every table and row of it to nowhere, so a copy that breaks off or cannot be read is never used.
save_database() {
  ( umask 077; mkdir -p "${1%/*}"; compose exec -T db pg_dump -U supabase_admin -Fc -d postgres < /dev/null > "$1" ) \
    && compose exec -T db pg_restore -f /dev/null < "$1" && return 0
  rm -f "$1"
  return 1
}
# A copy of the database alone (#4493, ADR 0057), into $copy_made: seconds, where a full backup of a large install takes
# about 20 minutes. It is compressed, so the database's own size on disk is room enough for it.
copy_database() {
  size=$(printf '%s\n' "select pg_database_size('postgres');" | compose exec -T db psql -X -U postgres -d postgres -At 2> /dev/null) || size=
  ( umask 077; mkdir -p "$dir/backups" )
  free_backups=$(backup_free_bytes "$dir/backups")
  if backup_space_readable "$size" && backup_space_readable "$free_backups" && [ "$free_backups" -lt "$size" ]; then
    fail "Not enough free space in $dir/backups for the copy of the database: it needs up to $size bytes, and $free_backups are free. Free space, then run this again. Nothing was changed."
  fi
  copy_made=$dir/backups/database-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump
  # It takes its name once it was read back whole.
  save_database "$copy_made.part" && mv "$copy_made.part" "$copy_made"
}

# The gtmworks command of the build $1 ($release_ref), into $stage before anything changes (#437): the get.sh that build's
# image carries, so the command on the PATH matches the version installed. An image from before #437 carries none: the
# release's tag is read instead, or main for a main build.
stage_command() {
  from=
  # Downloaded by name first: a run of an image that could not be downloaded (a full disk, a registry that does not answer)
  # would read as one that carries no command, and send its owner after the machine's internet access.
  docker image inspect "$release_ref" > /dev/null 2>&1 || docker pull "$release_ref" \
    || fail "Docker could not download gtmworks $1 ($release_ref): the reason is above. Nothing was changed."
  if ! docker run --rm "$release_ref" cat /app/release-source/scripts/get.sh > "$stage/gtmworks.sh" 2> /dev/null; then
    case "$1" in v*) from=https://raw.githubusercontent.com/$repository/$1/scripts/get.sh;; *) from=$get_url;; esac
    fetch "$from" "$stage/gtmworks.sh"
  fi
  [ "$(sed -n 2p "$stage/gtmworks.sh")" = "$marker" ] || fail "The gtmworks command of gtmworks $1${from:+ ($from)} is not the gtmworks installer. Nothing was changed."
}
place_command() { cp "$stage/gtmworks.sh" gtmworks.sh.tmp; chmod 755 gtmworks.sh.tmp; mv gtmworks.sh.tmp gtmworks.sh; }

# The command on the PATH runs the copy of get.sh kept in the install folder, for that folder.
install_command() {
  place_command
  bin=$HOME/.local/bin
  mkdir -p "$bin"
  folder=$(quote "$dir")
  printf '%s\n' '#!/bin/sh' "# The gtmworks command, written by get.sh: it runs the copy of get.sh kept in the install folder." \
    "exec sh $folder/gtmworks.sh --command --dir $folder \"\$@\"" > "$bin/gtmworks.tmp"
  chmod 755 "$bin/gtmworks.tmp"
  mv "$bin/gtmworks.tmp" "$bin/gtmworks"
  say "The gtmworks command is $bin/gtmworks: gtmworks status, gtmworks update, gtmworks backup, gtmworks restore <archive>."
  case ":${PATH:-}:" in *":$bin:"*) return;; esac
  # A profile that already names ~/.local/bin (Ubuntu's ~/.profile does) is left as it is.
  path_line='export PATH="$HOME/.local/bin:$PATH"'
  added=
  # zsh reads none of ~/.profile and the bash files: for a zsh user ~/.zshenv, read by every zsh, is made when missing.
  own=$HOME/.profile
  case "${SHELL:-}" in */zsh) own=${ZDOTDIR:-$HOME}/.zshenv;; esac
  for profile in "$HOME/.profile" "$HOME/.bash_profile" "$HOME/.bashrc" "$HOME/.zshrc" "$own"; do
    [ "$profile" = "$HOME/.profile" ] || [ "$profile" = "$own" ] || [ -f "$profile" ] || continue
    case "$added " in *" $profile "*) continue;; esac
    if [ -f "$profile" ] && grep -q '\.local/bin' "$profile"; then continue; fi
    printf '\n%s\n%s\n' '# Added by the gtmworks installer: the gtmworks command lives in ~/.local/bin.' "$path_line" >> "$profile"
    added="$added $profile"
  done
  if [ -n "$added" ]; then say "Added ~/.local/bin to the PATH in:$added. Open a new shell, or run: $path_line"
  else say "Your shell profile already puts ~/.local/bin on the PATH: open a new shell to use the gtmworks command."; fi
}

update_command() { if [ "$1" = main ] || [ "$1" = stable ]; then echo "gtmworks update --channel $1"; else echo "gtmworks update --version $1"; fi; }

# After a person's own install or update came up whole. The updater's own runs say how they ended themselves.
settle_failure() { [ -n "${GTMWORKS_UPDATE_PROGRESS:-}" ] || updates settled > /dev/null 2>&1 || true; }
op_install() {
  [ -n "${HOME:-}" ] || fail 'HOME is not set, so the gtmworks command has no ~/.local/bin to go in.'
  check_prerequisites
  need_curl
  own_files
  lock_update
  check_project_owner
  not_restoring
  [ ! -f "$dir/$switch_state" ] || ( cd "$dir" && switch_settle )
  # The updater's finish of an update that did not finish (#3411) is asked again under the lock: one a person finished
  # meanwhile with gtmworks install is not installed over again.
  if [ -n "${GTMWORKS_FINISH:-}" ] && ! unfinished; then
    say 'The update that did not finish was finished meanwhile: nothing to do.'
    return 0
  fi
  current=$(pending) interrupted=yes
  [ -n "$current" ] || current=$(recorded) interrupted=no
  requested=$version
  [ "$channel" != main ] || requested=main
  [ "$channel" != stable ] || [ -n "$version" ] || requested=stable
  existing=no finished=no running=
  if [ -f "$dir/.env.install" ]; then
    existing=yes
    cd "$dir"
    test ! -e scripts/install.sh || fail "$dir is a source checkout: install from source with sh scripts/install.sh there, or choose another folder with --dir."
    running=$(cat .install-release 2> /dev/null || true)
    [ -z "$running" ] || [ "$(sed -n 's/^release_image=//p' install.sh 2> /dev/null)" != "$running" ] || finished=yes
    if [ -n "$current" ]; then
      case "$requested" in
        ''|"$current") ;;
        stable) [ "$current" != main ] || fail "$dir runs gtmworks main. To move it to the latest stable release, run: $(update_command stable). Nothing was changed.";;
        *) fail "$dir already runs gtmworks $current. To move it to $requested, run: $(update_command "$requested"). Nothing was changed.";;
      esac
      target=$current
      # A first install records its release only once it has finished.
      if [ "$interrupted" = yes ] && [ -z "$(recorded)" ]; then say "Finishing the install of gtmworks $target in $dir, which did not finish; its keys and data are kept."
      elif [ "$interrupted" = yes ]; then say "Finishing the update of $dir to gtmworks $target, which did not finish; its keys and data are kept."
      else say "Repairing gtmworks $target in $dir; its keys and data are kept."; fi
    else
      # An install with data and no recorded release (a release installed by hand, or a first install that did not
      # finish): the release is chosen as for a new install, and checked against the data before anything changes.
      case "$requested" in ''|stable) target=$(latest_release);; *) target=$requested;; esac
      say "gtmworks in $dir has no recorded release; checking gtmworks $target against its data. Its keys and data are kept."
    fi
    applied=$(data_migrations) || fail "Could not read the migrations of the database in $dir: see gtmworks status. Nothing was changed."
  else
    # A first install the machine stopped in is finished with the target it began with, not one chosen again now (no
    # release list is read for it).
    if [ "$interrupted" = yes ]; then target=$current
    else
      target=${requested:-$(latest_release)}
      [ "$target" != stable ] || target=$(latest_release)
    fi
    say "Installing gtmworks $target into $dir."
    mkdir -p "$dir"
    cd "$dir"
    test ! -e scripts/install.sh || fail "$dir is a source checkout: install from source with sh scripts/install.sh there, or choose another folder with --dir."
  fi
  new_stage
  keep=no
  target_compose=$stage/docker-compose.install.yml
  if [ "$interrupted" = yes ] && [ -f .gtmworks-pending.d/install.sh ] && [ -f .gtmworks-pending.d/docker-compose.install.yml ]; then
    # The update the machine stopped in is finished with the files it saved, not with what the install now holds.
    cp .gtmworks-pending.d/install.sh .gtmworks-pending.d/docker-compose.install.yml "$stage/"
    check_assets "$stage"
  elif [ "$target" = main ] && [ "$current" = main ] && [ -f install.sh ] && [ -f docker-compose.install.yml ]; then
    # A repair keeps the main build it runs; moving to a newer one is an update, which backs up first.
    keep=yes
    target_compose=$dir/docker-compose.install.yml
    check_assets .
  else
    download_release "$target" "$stage"
  fi
  stage_command "$target"
  say "gtmworks $target: $release_ref"
  if [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ]; then
    if [ "$release_ref" != "${GTMWORKS_ELIGIBLE_TARGET:-}" ]; then
      say "The automatic update waits: the published main reference moved since the decision. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
      exit "$waits_status"
    fi
    if ! eligibility_revalidate "$release_ref" "${GTMWORKS_ELIGIBLE_TAG_CHECKED:-yes}" "$(pin_in_compose "$target_compose" plan-board)"; then
      say "The automatic update waits: ${eligibility_reason:-the eligibility proof no longer matches}. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
      exit "$waits_status"
    fi
  fi
  if [ "$existing" = yes ]; then
    if [ -z "$current" ] && [ "$finished" = yes ] && [ "$release_ref" != "$running" ]; then
      # A finished install moving to another release is an update: it backs up first and refuses older than the data.
      say "$dir runs $running: moving it to $target is an update."
      previous=
      update_to
      install_command
      install_updater
      own_data
      settle_failure
      publish_generation_pending
      return
    fi
    refuse_older "$target" "$applied" "$target_compose"
  fi
  [ "$keep" = yes ] || place_release "$stage"
  install_command
  install_updater
  data_created > /dev/null || claim_data
  # The target and its two files (now in place) are recorded before the installer runs, so an install that stops in the
  # middle is finished with the build it began with: a first install's version is recorded even when it stops after
  # migrations, and a main build by its digest.
  pin=$target
  [ "$target" != main ] || pin=main@${release_ref##*@}
  save_pending "$pin" .
  # The updater's own finish of an update that did not finish (#3411) is asked again right before it starts anything, as an
  # automatic update is before it switches: someone who came back or an Agent that began working meanwhile holds it.
  # Every image the installer runs before its Engines start is downloaded before that asking, as an update's are (#3116),
  # so no download is left between it and the Engines' recreation. A person's own gtmworks install, and Update now, name
  # no decision and never wait.
  automatic_images "$dir" || fail "Could not download the images gtmworks $target runs, so the update that did not finish waits: the release from before keeps serving."
  automatic_quiet || automatic_waits
  if [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ] && ! eligibility_revalidate "$release_ref" "${GTMWORKS_ELIGIBLE_TAG_CHECKED:-yes}" "$(pin_in_compose "$target_compose" plan-board)"; then
    say "The automatic update waits: ${eligibility_reason:-the eligibility proof no longer matches}. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
    exit "$waits_status"
  fi
  run_installer || { status=$?; say_way_back >&2; exit "$status"; }
  record_target "$target"
  forget_update_dump
  own_data
  settle_failure
  publish_generation_pending
}

# Whether the install's files are not those of the release it runs (#3411): an install or update did not finish, as when
# an update's migrations may have run before an Engine failed to start (it stays on that release's files). gtmworks update
# refuses it; the updater finishes it with gtmworks install, as a person would.
unfinished() {
  files_release=$(sed -n 's/^release_image=//p' "$dir/install.sh" 2> /dev/null || true)
  finished_release=$(cat "$dir/.install-release" 2> /dev/null || true)
  [ -z "$finished_release" ] || [ "$files_release" != "$finished_release" ]
}
op_update() {
  check_prerequisites
  need_curl
  in_install
  lock_update
  check_project_owner
  not_restoring
  switch_settle
  previous=$(recorded)
  running=$(cat .install-release 2> /dev/null || true)
  if unfinished; then
    say "The files in $dir are not those of the release it runs: an install or update did not finish. Repair it first with: gtmworks install. Nothing was changed." >&2
    say_way_back >&2
    exit 1
  fi
  if [ -n "$version" ]; then target=$version
  elif [ "$channel" = main ] || { [ -z "$channel" ] && [ "$previous" = main ]; }; then target=main
  else target=$(latest_release); fi
  report_stage download
  new_stage
  download_release "$target" "$stage"
  if [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ]; then
    if [ "$target" != main ] || [ "$release_ref" != "${GTMWORKS_ELIGIBLE_TARGET:-}" ]; then
      say "The automatic update waits: the published main reference moved since the decision. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
      exit "$waits_status"
    fi
    if ! eligibility_revalidate "$release_ref" "${GTMWORKS_ELIGIBLE_TAG_CHECKED:-yes}" "$(pin_in_compose "$stage/docker-compose.install.yml" plan-board)"; then
      say "The automatic update waits: ${eligibility_reason:-the eligibility proof no longer matches}. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
      exit "$waits_status"
    fi
  fi
  if [ "$target" = main ] && not_newer "$release_ref"; then
    say "The newest main build this machine can read, $release_ref, is not newer than the one $dir runs ($running): nothing to update."
    return
  fi
  stage_command "$target"
  # A Company whose Agents still wait for this release (#4492) takes it with this update, when a person asks for it.
  if [ "$release_ref" = "$running" ] && { [ -n "${GTMWORKS_AUTOMATIC_UPDATE:-}" ] || [ -z "$(agents_waiting)" ]; }; then
    record_target "$target"
    place_command
    say "gtmworks $target ($release_ref) already runs in $dir: nothing to update."
    return
  fi
  install_updater
  update_to
  own_data
  settle_failure
}

previous_files_back() {
  cp "$stage/previous-compose.yml" docker-compose.install.yml
  cp "$stage/previous-install.sh" install.sh
  drop_pending
  rm -f "$way_back_file"
}
# The backup before the update could not take the install lock (exit 75): nothing was placed or run, so the update exits
# 75 too, and the updater asks it again on its next run instead of recording it failed (#1596).
install_lock_held() {
  say "Another install step held the install lock, so nothing was updated: gtmworks ${previous:-(the previous release)} keeps serving. Run gtmworks update again once it finishes." >&2
  exit 75
}
# An automatic update is decided while the install is quiet (#2889), then pulls, backs up and only then switches versions,
# which can take minutes. A Member who came back or an Agent that began working meanwhile holds it (#3079): it is asked
# again right before the backup and right before the switch, the only two steps that hold or stop what serves. The
# updater names the moment it decided in GTMWORKS_AUTOMATIC_UPDATE; a person's own gtmworks update and Update now name
# none and never wait (ADR 0058). Busy is what each Engine's own live work report says, as the quiet hour reads it
# (engines_look, #3096), so work that began during the backup is seen; a person's use is the app's own record of it,
# moved past the moment of the decision. Returns 0 while still quiet.
automatic_quiet() {
  case "${GTMWORKS_AUTOMATIC_UPDATE:-}" in ''|*[!0-9]*) return 0;; esac
  # The pages that switch while people work wait for nobody (#4495).
  [ -z "${GTMWORKS_PAGES_SWITCH:-}" ] || return 0
  # The pages alone touch no Agent (#4492): only a person's use holds them.
  if [ -n "$pages_alone" ]; then holding=; else engines_look; fi
  # The 24-hour fallback decided it (the updater says so in GTMWORKS_AUTOMATIC_FALLBACK): it is held by what holds the
  # fallback, not by an Engine that answers neither way.
  [ -z "${GTMWORKS_AUTOMATIC_FALLBACK:-}" ] || [ -n "$pages_alone" ] || holding=$fallback_holding
  if [ -n "$holding" ]; then
    # The quiet hour counts again from now: the updater's own record of the last time it saw an Agent working.
    date +%s > .gtmworks-busy-at
    if [ -n "$busy" ]; then waiting="an Agent began working after it was decided ($busy)"
    else waiting="an Engine's work could not be checked after it was decided ($unverified)"; fi
    return 1
  fi
  last_use || { waiting='the database did not answer when it was asked who used gtmworks'; return 1; }
  if [ -n "$used" ] && [ "$used" -le $(( $(date +%s) - GTMWORKS_AUTOMATIC_UPDATE )) ]; then
    waiting="someone used gtmworks $(minutes "$used") ago, after it was decided"
    return 1
  fi
  return 0
}
# Held: nothing was switched, the release that runs keeps serving as it was, and the updater keeps the update due. Its
# exit status is waits_status, which only an automatic update returns and the updater reads as a wait, not a failure
# (75 is the installer's: another install held the lock). A backup already taken is kept, and named.
waits_status=76
automatic_waits() {
  say "The automatic update waits: $waiting. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving as it was.${archive:+ The backup it took is kept: $archive}"
  update_waits
}
# Every wait ends here, once it has said why: a backup the update already took ($archive) is kept for a later try. A copy
# of the database alone ($copy) goes: the next try takes its own in seconds.
update_waits() {
  [ -z "$copy" ] || rm -f -- "$copy"
  [ -z "$archive" ] || keep_waiting_backup
  exit "$waits_status"
}
# An update that waits after its backup keeps the archive it took and checked, and a later try uses it instead of taking
# another (#4451): a backup of a large install takes about 20 minutes, and people come back in them. The archive is a
# backup of the release that runs, not of the target, so a newer target uses it too. It is used only while it is less
# than kept_backup_age old, was taken on the release, the data volume and the migrations the install has now, and is the
# very file recorded, unchanged; otherwise the try backs up again. What people wrote after it is lost by a restore, so the line
# that says how to go back names the moment it was taken. Only an automatic update uses one: Update now and a person's
# own gtmworks update take their own when they need one.
# One archive is kept per target, not one per try (#3084): a try that waits for the same target with a newer archive
# removes the one the earlier wait kept, and records its own. Only an archive gtmworks named in the install's backups
# folder (backup_archives) is ever removed: one a person named or took by hand is never recorded here.
# The record, a line each: the target, the archive, the second its backup began, the release that ran, when the data
# volume was made (a restore makes it anew, so an archive from before one is never used), the archive's SHA-256, then the
# migrations the database had applied. One from before #4451 holds the first two, so its archive is not used again.
# install.sh store_needed reads line 2, so that a backup of the store waits there with it.
waiting_record=.gtmworks-deferred-backup
kept_backup_age=7200
waiting_line() { sed -n "$1p" "$dir/$waiting_record" 2> /dev/null || true; }
archive_checksum() { sha256sum < "$1" 2> /dev/null | cut -d' ' -f1; }
keep_waiting_backup() {
  earlier_target=$(waiting_line 1)
  earlier=$(waiting_line 2)
  if [ "$earlier_target" = "$target" ] && [ -n "$earlier" ] && [ "$earlier" != "$archive" ] && [ "${earlier%/*}" = "$dir/backups" ] \
    && backup_archives "$dir/backups" | grep -Fqx -- "${earlier##*/}"; then
    if rm -f -- "$earlier"; then say "The backup an earlier wait kept for $target is removed: $earlier"
    else printf 'Could not remove the backup an earlier wait kept: %s\n' "$earlier" >&2; fi
  fi
  # One used again keeps the moment and the checksum it was recorded with: waiting again never makes it younger. One in the
  # store has none: the store is asked whether it holds it whole.
  if names_store_backup "$archive"; then backup_checksum=store; fi
  [ -n "$backup_checksum" ] || backup_checksum=$(archive_checksum "$archive")
  printf '%s\n' "$target" "$archive" "$backup_at" "$running" "$(data_created || true)" "$backup_checksum" "$applied" > "$dir/$waiting_record" \
    || printf 'Could not record the backup this wait keeps: %s\n' "$archive" >&2
}
# Whether this automatic update can use the archive an earlier wait kept. Sets archive_made, backup_at and backup_checksum.
kept_backup() {
  case "${GTMWORKS_AUTOMATIC_UPDATE:-}" in ''|*[!0-9]*) return 1;; esac
  kept=$(waiting_line 2) kept_at=$(waiting_line 3) kept_checksum=$(waiting_line 6)
  case "$kept_at" in ''|*[!0-9]*) return 1;; esac
  kept_for=$(( $(date +%s) - kept_at ))
  [ "$kept_for" -ge 0 ] && [ "$kept_for" -lt "$kept_backup_age" ] || return 1
  [ -n "$running" ] && [ "$(waiting_line 4)" = "$running" ] || return 1
  data_made=$(data_created) && [ -n "$data_made" ] && [ "$(waiting_line 5)" = "$data_made" ] || return 1
  [ "$(waiting_line '7,$')" = "$applied" ] || return 1
  # The file is read whole last, once everything else holds.
  if names_store_backup "$kept"; then run_installer store check "$kept" > /dev/null || return 1
  else [ -f "$kept" ] && [ -n "$kept_checksum" ] && [ "$(archive_checksum "$kept")" = "$kept_checksum" ] || return 1; fi
  archive_made=$kept backup_at=$kept_at backup_checksum=$kept_checksum
}
# The database as it is right before an update that uses a kept archive switches (#4451): people wrote to it after that
# archive, and the updater puts the archive back when the new version does not come up. It is on the schema of the
# release that runs, and is asked for before the last asking whether the install is quiet, so a use after it holds the try.
# Nothing takes it for a backup (backup_archives). It goes once the install runs a release whole (forget_update_dump).
update_dump=database-before-update.dump
forget_update_dump() { rm -f "$dir/backups/$update_dump"; }
dump_database() {
  say 'Saving the database as it is now, beside the backup an earlier try took...'
  forget_update_dump
  if save_database "$dir/backups/$update_dump"; then return 0; fi
  say 'The database could not be saved (see above), so this try does not use that backup.' >&2
  return 1
}
# An update that goes ahead with a kept archive makes it the way back from the release it moves to: it is no longer a
# wait's, so no later wait uses or removes it. One in the store is written down as the last update's, which no later backup
# pushes out of the store (install.sh store_needed) until the next update has its own.
update_backup=.gtmworks-update-backup
forget_waiting_backup() {
  ! names_store_backup "$archive" || printf '%s\n' "$archive" > "$dir/$update_backup"
  [ "$(waiting_line 2)" != "$archive" ] || rm -f "$dir/$waiting_record"
}
# A moment, in seconds, as a person reads it on this server.
moment() { date -d "@$1" '+%Y-%m-%d %H:%M %Z'; }
# How to go back to $back, the release this update moved from. When that takes a restore, the line names the moment the
# backup was taken: people work while a backup is made, and after it, and a restore loses what they wrote since.
say_go_back() {
  # The same release over itself, for the Companies whose Agents waited for it (#4492): there is none to go back from.
  [ "$release_ref" != "$running" ] || return 0
  now=$(database_migrations) || now=
  if [ -z "$previous" ]; then
    say "The release this install ran before is not recorded, so there is no command to go back to it."
  elif [ "$now" = "$applied" ]; then
    say "To go back to $back: $(update_command "$back")"
  elif [ -n "$copy" ]; then
    say "To go back to $back, with the database of the copy taken at $(moment "$copy_at"): gtmworks restore $(quote "$copy") --version $back"
  elif [ -z "$archive" ]; then
    say "This update migrated the database and took no backup (--no-backup), so going back to $back needs a backup made before it."
  else
    say "To go back to $back, with the data of the backup taken at $(moment "$backup_at"): gtmworks restore $(quote "$archive") --version $back"
  fi
}
# The time someone last used gtmworks, in seconds, as the app wrote it into $used (empty when nobody has yet); fails when
# the database does not answer.
last_use() {
  row=$(updates read 2> /dev/null) || return 1
  IFS='|' read -r _ _ _ used _ _ <<ROW
$row
ROW
  case "$used" in *[!0-9]*) used=;; esac
}
# An automatic update asks whether the install is still quiet right before it switches (#3079), and its installer then
# recreates the Engines. So that no download is left between that last asking and the recreation, where a Turn begun
# meanwhile would be cut (#3116), every image the installer runs before its Engines start is downloaded before the first
# asking: the node helper that validates the settings, the alpine helper the backup before a drop runs, the gateway that
# checks its configuration, the database services an install starts first (#3411), the work sandbox image and the Engine
# image of the release's template. The installer's own pulls of them then find them here. A download that
# fails stops the update before anything is changed. A person's own update and Update now leave the downloads to the
# installer, as before.
automatic_images() {
  case "${GTMWORKS_AUTOMATIC_UPDATE:-}" in ''|*[!0-9]*) return 0;; esac
  release_images ${1:+"$1"}
}
# Those downloads, for the update above and for a go-back, which removes the data volumes before its installer runs: a
# registry that refused then would leave no gtmworks at all.
release_images() {
  # The folder that holds the release's two files: the update's stage, or the install itself for a finish (#3411).
  files=${1:-$stage}
  engine_image=
  if template=$(docker run --rm "$release_ref" cat /app/install/scripts/engine-template.yml); then
    # The first image the template names is the Engine's (scripts/release-assets.mjs checks it is pinned): one it cannot
    # read stops the run rather than leave the Engine's download for later.
    engine_image=$(printf '%s\n' "$template" | sed -n 's/^ *image: *\([^$ ][^ ]*\) *$/\1/p' | head -n 1)
    [ -n "$engine_image" ] || return 1
  # A release from before Engines had a template of their own (v0.1) names every image in its Compose file.
  elif grep -q engine-template "$files/install.sh"; then return 1; fi
  helpers=$(sed -n 's/^node_image=//p; s/^alpine_image=//p; s/^sandbox_image=//p' "$files/install.sh")
  # Every service image the release's compose file pins: the gateway, and the database, auth, rest and storage services an
  # install starts before its Engines (#3411); the app's own images are the release, pulled already.
  service_images=$(sed -n 's/^    image: \([^ ]*@sha256:[^ ]*\) *$/\1/p' "$files/docker-compose.install.yml")
  # Each is pinned by digest, so one Docker already holds for its own platform is exactly the image the release names: a
  # warm host's update does not wait on the registry for it, nor fail while the registry does not answer (#3195). One held
  # for another platform, or whose platform cannot be read, is pulled (#3212).
  host_platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}' 2> /dev/null) || host_platform=
  for one in $helpers $service_images $engine_image; do
    case "$one" in *@sha256:*)
      held_platform=$(docker image inspect --format '{{.Os}}/{{.Architecture}}' "$one" 2> /dev/null) || held_platform=
      if [ -n "$host_platform" ] && [ "$held_platform" = "$host_platform" ]; then continue; fi;;
    esac
    docker pull "$one" || return 1
  done
}
# Whether this update can move the pages alone, with no more than a copy of the database before it (#4492, #4493, ADR 0057):
# one of an install on the main channel whose release applies no cutover, changes no service around the app,
# pins the Engine that runs and names the plugin each Engine loaded as one its pages work with. No Engine and no work sandbox
# is touched: a Company whose Agents the release changes takes it by itself, once they have finished (follow_agents). The
# release's own installer says so, against what runs (install.sh agents-follow). Any other answer, one that cannot be read
# included, is a full backup and everything together, and the line it prints says why. An install that follows tagged
# releases always takes that path.
# Update now and a person's own update ask the same (#5774), with more that must hold first: a full backup from the last 26
# hours, as nothing newer holds the Agents' files; an updater, which gives each Company's Agents the release later; and a
# newer build of main to move to, as one that runs already is asked for again only to bring the Companies that wait for it.
# Written when an update that copied only the database found, right before it migrated, that the Agents cannot follow: until
# an update is installed, each try takes the full backup, so two answers that differ never hold updates for good.
copy_refused=.gtmworks-copy-refused
# The published build whose installer said no: the pages do not go before the quiet hour for it again (auto_due).
together_file=.gtmworks-needs-quiet
agents_follow_release() {
  follow_status=1
  if [ "$previous" != main ]; then why_full='this install does not follow the main channel.'; return 1; fi
  case "${GTMWORKS_AUTOMATIC_UPDATE:-}" in ''|*[!0-9]*)
    if [ "$target" != main ]; then why_full='it does not move to the newest version of the main channel.'
    elif [ "$release_ref" = "$running" ]; then why_full='it brings the Agents that still wait for the version that runs.'
    elif [ -z "$(updater_kind)" ]; then why_full='the updater, which gives the Agents the version later, is not installed.'
    elif ! recent_full_backup; then why_full='there is no full backup from the last 26 hours.'; fi
    [ -z "$why_full" ] || return 1;;
  esac
  if [ -f "$dir/$copy_refused" ]; then why_full='the last one copied only the database, and then found that the Agents cannot take it later.'
  # A release from before #4492 has no answer.
  elif ! grep -q 'agents-follow' "$stage/install.sh"; then why_full='the release does not say whether its pages can go first.'
  elif why_full=$( cd "$stage" && sh ./install.sh agents-follow "$dir" 2>&1 < /dev/null ); then return 0
  else follow_status=$?; fi
  printf '%s\n' "${release_ref##*@}" > "$dir/$together_file"
  return 1
}
say_copies() {
  [ -z "$archive" ] || say "Backup: $archive"
  [ -z "$copy" ] || say "Database copy: $copy"
}
# From a finished install of $running ($previous, when recorded) to $target, whose files are in $stage.
update_to() {
  say "Updating gtmworks ${previous:-(unrecorded)} to $target: $release_ref"
  docker pull "$release_ref"
  automatic_images || fail "Could not download the images $target runs, so nothing was updated: the release you run keeps serving."
  applied=$(database_migrations) || fail "Could not read the database's migrations: is gtmworks running? See gtmworks status. Nothing was changed."
  refuse_older "$target" "$applied" "$stage/docker-compose.install.yml"
  if [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ] && ! eligibility_revalidate "$release_ref" "${GTMWORKS_ELIGIBLE_TAG_CHECKED:-yes}" "$(pin_in_compose "$stage/docker-compose.install.yml" plan-board)"; then
    say "The automatic update waits: ${eligibility_reason:-the eligibility proof no longer matches}. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
    exit "$waits_status"
  fi
  archive= copy= why_full=
  if [ -n "${GTMWORKS_PAGES_SWITCH:-}" ] && ! pages_published; then automatic_waits; fi
  automatic_quiet || automatic_waits
  if [ "$backup" = yes ] && agents_follow_release; then
    pages_alone=yes
    say "This update leaves every Company's Agents running, so only the database is copied before it. Agents it changes take it later, each Company's once they have finished."
    report_stage backup
    copy_at=$(date +%s)
    copy_database || fail 'The database could not be copied, so nothing was updated: the release you run keeps serving. See the lines above for why.'
    copy=$copy_made
    say "Database copy: $copy"
    say "The copy was taken at $(moment "$copy_at"), and was read back whole."
  elif [ -n "${GTMWORKS_PAGES_SWITCH:-}" ]; then
    # Never for this build again: it is the quiet hour's.
    switch_held_for "$(pages_code "$follow_status")" "$switch_never"
    waiting="this release cannot go in while people and Agents work: ${why_full%.}"
    automatic_waits
  elif [ -n "$pages_alone" ]; then
    # Decided while an Agent works, for the pages alone, and this release needs everything together.
    waiting="an Agent is working, and this release cannot go in without the Agents: ${why_full%.}"
    automatic_waits
  elif [ "$backup" = yes ]; then
    [ -z "$why_full" ] || say "This update takes the full backup: $why_full"
    if kept_backup && dump_database; then
      say 'Using the backup an earlier try took before it waited: it is less than 2 hours old, and the install still has the release, the data and the migrations it was taken on.'
    else
      backup_checksum=
      say 'Backing up before the update: gtmworks keeps serving while it copies...'
      report_stage backup
      backup_at=$(date +%s)
      take_backup || { status=$?; [ "$status" -eq 75 ] || fail 'The backup failed, so nothing was updated: the release you run keeps serving. See the lines above for why.'; install_lock_held; }
    fi
    archive=$archive_made
    say "Backup: $archive"
    say "The backup was taken at $(moment "$backup_at")$(! names_store_backup "$archive" || printf ', in %s' "$(backup_store)")."
  fi
  automatic_quiet || automatic_waits
  if [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ] && ! eligibility_revalidate "$release_ref" "${GTMWORKS_ELIGIBLE_TAG_CHECKED:-yes}" "$(pin_in_compose "$stage/docker-compose.install.yml" plan-board)"; then
    say "The automatic update waits: ${eligibility_reason:-the eligibility proof no longer matches}. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving.${archive:+ The backup it took is kept: $archive}" >&2
    update_waits
  fi
  cp docker-compose.install.yml "$stage/previous-compose.yml"
  cp install.sh "$stage/previous-install.sh"
  # A main build is named by its digest to go back to it, so its two files are kept: main moves on.
  back=$previous
  if main_ref "$running"; then
    back=main@${running##*@}
    mkdir -p ".gtmworks-main/${running##*@sha256:}"
    cp install.sh docker-compose.install.yml ".gtmworks-main/${running##*@sha256:}/"
    touch ".gtmworks-main/${running##*@sha256:}"
  fi
  # Only an update that goes ahead removes older copies: one that waits would push out the last update's way back.
  [ -z "$copy" ] || prune_copies "$dir/backups" "$copy"
  # #3504: the held private warm-up path on the designated install. It switches only an eligible presentation-only
  # pair, by validated paired routing and rollback by routing; every other automatic update keeps the installer below.
  if [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ] && warm_activated; then
    warm_switch_to "$archive"
    forget_waiting_backup
    say_go_back
    return 0
  fi
  pin=$target
  [ "$target" != main ] || pin=main@${release_ref##*@}
  forget_waiting_backup
  if [ -n "${GTMWORKS_PAGES_SWITCH:-}" ] && ! switch_begin; then
    waiting='the pages that run could not be told, so nothing could be switched beside them'
    automatic_waits
  fi
  save_pending "$pin" "$stage"
  place_release "$stage"
  report_stage install
  # With only the database copied, the installer asks again, before its first migration, that the Agents can follow (#4492,
  # #4493): one that finds otherwise stops there with waits_status, and the next try takes the full backup.
  keep_way_back
  if GTMWORKS_DATABASE_COPY=$copy GTMWORKS_AGENTS_FOLLOW=$pages_alone run_installer update; then :; else
    status=$?
    # The installer records the release it runs only once that release serves whole: what failed after it is a step the
    # version does without, so the version stays. Putting the one before back would stop everyone twice for nothing, and
    # again at every try.
    case "$status" in 75|"$waits_status") ;; *)
      if [ "$(cat .install-release 2> /dev/null || true)" = "$release_ref" ]; then
        record_target "$target"
        rm -f "$copy_refused" "$together_file" "$ahead_file"
        place_command
        [ -z "${GTMWORKS_PAGES_SWITCH:-}" ] || switch_done
        say "gtmworks $target is running: $release_ref. A later step of its update stopped (exit $status, above): run gtmworks install to try that step again." >&2
        say_copies >&2
        exit "$status"
      fi;;
    esac
    [ -z "${GTMWORKS_PAGES_SWITCH:-}" ] || switch_failed "$status"
    # 75: this update's installer could not take its lock and ran nothing, but the step that held it may have run on the
    # files this update placed, migrations included (#1596). The update waits for that lock itself, and under it judges
    # the schema and puts the previous release's files back, so nothing moves the schema between the two. It keeps 75, so
    # the updater asks it again, only while the previous release's files are back on the schema it was serving on.
    if [ "$status" -eq 75 ]; then
      say "Another install step held the install lock, so the update to $target did not run." >&2
      exec 6>.install.lock
      if ! flock -w "$install_lock_wait" 6; then
        exec 6>&-
        say "Another install step still holds the install lock, so this update cannot tell what it changed: $target's files stay in place. Run gtmworks install once it finishes." >&2
        say_copies >&2
        exit 1
      fi
    elif [ "$status" -ne "$waits_status" ] || [ -z "$copy" ]; then
      say "The update to $target failed (exit $status)." >&2
    fi
    now=$(database_migrations) || now='(unreadable)'
    if [ "$now" = "$applied" ]; then
      # Its migrations rolled back, so the previous release's files go back with the schema it was serving on.
      # The new release's two files, moved here from $stage, are kept there for a person's update that goes again below.
      [ "$status" -ne "$waits_status" ] || cp docker-compose.install.yml install.sh "$stage/"
      previous_files_back
      [ "$status" -ne 75 ] || exec 6>&-
      returned=0
      # Putting the previous release back is no stage of this update's progress (#3098): its installer reports none.
      # The pages alone went, so they alone go back.
      GTMWORKS_UPDATE_PROGRESS= GTMWORKS_AGENTS_FOLLOW=$pages_alone run_installer update > "$stage/return.log" 2>&1 || returned=$?
      if [ "$returned" -eq 0 ]; then
        say "gtmworks ${previous:-(the previous release)} keeps serving, on its own files again." >&2
        # A held install lock is a wait too: the updater asks this update again on its next run.
        if [ "$status" -eq 75 ] && [ -n "$archive" ] && [ -n "${GTMWORKS_AUTOMATIC_UPDATE:-}" ]; then keep_waiting_backup; fi
        # Nothing was migrated and the next try takes its own copy, so this one goes.
        [ "$status" -ne "$waits_status" ] || : > "$copy_refused"
        case "$status" in 75|"$waits_status") [ -z "$copy" ] || { rm -f -- "$copy"; copy=; };; esac
        # A person's update waits for no next try (#5774): it goes again at once, with the full backup $copy_refused asks for.
        if [ "$status" -eq "$waits_status" ] && [ -z "${GTMWORKS_AUTOMATIC_UPDATE:-}" ]; then
          pages_alone=
          report_stage download
          update_to
          return
        fi
      elif [ "$returned" -eq 75 ] && [ "$status" -eq 75 ]; then
        cat "$stage/return.log" >&2
        say "The previous release's files are back; another install step holds the install lock again. Run gtmworks update again once it finishes." >&2
      else
        cat "$stage/return.log" >&2
        say "Putting the previous release's files back did not finish: run gtmworks install." >&2
        case "$status" in 75|"$waits_status") status=1;; esac
      fi
    else
      # Its migrations may have run, so the data may now be $target's: the install is recorded as $target, and a repair
      # (gtmworks install) finishes $target rather than putting back a release older than the data.
      record_target "$target"
      [ "$status" -ne 75 ] || exec 6>&-
      case "$status" in 75|"$waits_status") status=1;; esac
      say "Its migrations may have been applied before it failed, so this install stays on $target: run gtmworks install to finish it." >&2
      keep_way_back
      say_way_back >&2
    fi
    say_copies >&2
    exit "$status"
  fi
  record_target "$target"
  rm -f "$copy_refused" "$together_file" "$ahead_file"
  place_command
  [ -z "${GTMWORKS_PAGES_SWITCH:-}" ] || switch_done
  ! switch_on || pages_waiting ''
  say "gtmworks $target is running: $release_ref"
  say_copies
  say_go_back
}

# The checks install.sh restore makes of an archive, made before anything changes: only the backup's own entries, none
# outside it, and each of them present. The Agents' data (opt/data, #349) is accepted when the archive holds it and not
# required: an archive the installer made before #349 restores, and install.sh says what it lacks.
check_archive() {
  # The target release's own installer makes the same check a restore makes, before anything changes (#378, T4): the
  # archive's entries, the Engines it holds and their keys are one check, not two that can drift. A release made before
  # this check keeps the copy below for archives it can restore. A gzip archive has no index, so listing it is one full
  # read: only that copy makes the list (#4411), and nothing after this function may use it. A release with the check
  # refuses entries it cannot restore in that check, so the questions about older releases at the end are not for it.
  if grep -q 'check-restore' "$stage/install.sh"; then
    checked=$( ( cd "$stage" && sh ./install.sh check-restore "$archive" ) 2>&1 ) \
      || fail "$checked Nothing was changed."
    return 0
  fi
  entries=$(docker run --rm -i "$alpine_image" tar -tzf - < "$archive") || fail "$archive cannot be read as a gtmworks backup archive. Nothing was changed."
  bad=$(printf '%s\n' "$entries" | while IFS= read -r entry; do
    case "$entry" in /*|*../*|../*|*/..|..) printf 'an unsafe path: %s\n' "$entry"; break;; esac
    case "$entry" in .env.install|engines.list|var/lib/postgresql/data/*|etc/postgresql-custom/*|var/lib/storage/*|opt/data|opt/data/*|engines|engines/*|.engines|.engines/*) ;; *) printf 'an entry no backup holds: %s\n' "$entry"; break;; esac
  done)
  [ -z "$bad" ] || fail "$archive is not a gtmworks backup: it holds $bad. Nothing was changed."
  for entry in var/lib/postgresql/data/ etc/postgresql-custom/ var/lib/storage/ .env.install; do
    printf '%s\n' "$entries" | grep -Fqx -- "$entry" || fail "$archive is not a complete gtmworks backup: it has no $entry. Nothing was changed."
  done
  # Every Company's Engine is in the archive as one data folder per Engine under engines/, named as its folder under
  # .engines/ (its key), or, in an archive made before that (#386), as the first Engine's data at opt/data. An archive
  # naming an Engine without its data, data without its key, or both layouts at once cannot be fully restored.
  data_engines=$(printf '%s\n' "$entries" | sed -n 's#^engines/\([^/][^/]*\)/.*#\1#p' | sort -u)
  key_engines=$(printf '%s\n' "$entries" | sed -n 's#^\.engines/\([^/][^/]*\)/\.env$#\1#p' | sort -u)
  if printf '%s\n' "$entries" | grep -Eq '^engines/'; then
    printf '%s\n' "$entries" | grep -Eq '^opt/data(/|$)' \
      && fail "$archive is not a gtmworks backup: it holds one Engine's data at opt/data and every Engine's data under engines/. Nothing was changed."
    [ "$data_engines" = "$key_engines" ] \
      || fail "$archive is not a complete gtmworks backup: it does not hold every Company Engine. Nothing was changed."
    if [ -n "$data_engines" ]; then
      printf '%s\n' "$data_engines" | grep -qx first \
        || fail "$archive is not a complete gtmworks backup: it does not hold the first Engine. Nothing was changed."
    fi
  else
    other=$(printf '%s\n' "$key_engines" | grep -vx first | grep . || true)
    [ -z "$other" ] \
      || fail "$archive is not a complete gtmworks backup: it names an Engine without its data ($(printf '%s' "$other" | tr '\n' ' ')). Nothing was changed."
  fi
  # An Engine folder in the archive is named like an Engine and holds only its ENGINE_KEY (64 hex characters) (#378, X2).
  # install.sh writes each Engine's own file from that key with this release's standard names; a name or a line that
  # could point the install network or the database's volume at something else is refused before anything changes.
  for name in $key_engines; do
    printf '%s\n' "$name" | grep -Eq '^[a-z0-9-]+$' \
      || fail "$archive is not a gtmworks backup: it names an Engine folder that is not usable ($name). Nothing was changed."
    key=$(docker run --rm -i "$alpine_image" tar -xzOf - ".engines/$name/.env" < "$archive" 2> /dev/null | sed -n 's/^ENGINE_KEY=//p') \
      || fail "$archive is not a gtmworks backup: the Engine $name cannot be read. Nothing was changed."
    printf '%s\n' "$key" | grep -Eq '^[a-f0-9]{64}$' \
      || fail "$archive is not a gtmworks backup: the Engine $name has no usable key. Nothing was changed."
  done
  # A release from before #349 refuses an archive holding the Agents' data, but only once the volumes are gone: ask its
  # install.sh first.
  if printf '%s\n' "$entries" | grep -Eq '^opt/data(/|$)' && ! grep -Fq 'opt/data/*' "$stage/install.sh"; then
    fail "gtmworks $version cannot restore $archive: it holds the Agents' data, which releases before it cannot restore. Restore it with a newer release. Nothing was changed."
  fi
  # So does a release from before #385, whose restore knows no .engines/ (the Engines' keys).
  if printf '%s\n' "$entries" | grep -Eq '^\.engines(/|$)' && ! grep -Fq '.engines/*' "$stage/install.sh"; then
    fail "gtmworks $version cannot restore $archive: it holds the Engines' keys, which releases before it cannot restore. Restore it with a newer release. Nothing was changed."
  fi
  # And one from before #386, whose restore knows no engines/ (each Company's Engine data).
  if printf '%s\n' "$entries" | grep -Eq '^engines/' && ! grep -Fq 'engines|engines/*' "$stage/install.sh"; then
    fail "gtmworks $version cannot restore $archive: it holds each Company's Engine data, which releases before it cannot restore. Restore it with a newer release. Nothing was changed."
  fi
}
# The archive's settings, checked as install.sh restore checks them (completed, then validated) but with the tool of the
# release that will run them, before anything stops: a restore that refused them later would leave an empty install.
check_archive_settings() {
  ( umask 077; docker run --rm -i "$alpine_image" tar -xzOf - .env.install < "$archive" > "$stage/archive.env" ) && sed -i '/^GTMWORKS_BACKUP_STORE/d' "$stage/archive.env" \
    || fail "Could not read the settings (.env.install) in $archive. Nothing was changed."
  ( umask 077; docker run --rm --env-file "$stage/archive.env" "$release_ref" node /app/install/lib/install-env.mjs missing > "$stage/archive.missing" ) \
    || fail "Could not check the settings in $archive with gtmworks $version. Nothing was changed."
  ( umask 077; { cat "$stage/archive.env"; if [ -n "$(tail -c 1 "$stage/archive.env")" ]; then echo; fi; cat "$stage/archive.missing"; } > "$stage/archive.complete" )
  docker run --rm --env-file "$stage/archive.complete" "$release_ref" node /app/install/lib/install-env.mjs validate complete \
    || fail "The settings in $archive (its .env.install) are not valid for gtmworks $version, for the reason above. Nothing was changed."
  rm -f "$stage/archive.env" "$stage/archive.missing" "$stage/archive.complete"
}
# The migrations the archive's database applied: its data folder, unpacked in a throwaway container of the database
# image the release runs, is read by Postgres in single-user mode (no server, no network, no settings of its own). The
# Plan board Add-on's own migrations are read too, as plan-board/<name> (#1790): its schema is the install's as much as
# gtmworks's, so a go-back across one takes the archive's release.
archive_migrations() {
  db_image=$(sed -n '/^  db:$/,/^  [^ ]/s/^    image: //p' "${1:-$stage/docker-compose.install.yml}" | head -n 1)
  [ -n "$db_image" ] || fail "The compose file of gtmworks ${version:-$(recorded)} names no database image. Nothing was changed."
  read_out=$(docker run --rm -i --user postgres --entrypoint sh "$db_image" -ec '
    mkdir -p /tmp/check/var/lib/postgresql && cd /tmp/check
    tar -xzf - var/lib/postgresql/data
    chmod 700 var/lib/postgresql/data
    : > empty.conf
    single() { postgres --single -D /tmp/check/var/lib/postgresql/data -c config_file=/tmp/check/empty.conf -c shared_preload_libraries= postgres; }
    core=$(printf "%s\n" "$1" | single) || exit 1
    printf "%s\n" "$core"
    printf "%s\n" "$core" | grep -Eq "has_addon = \"[tf]\"" || exit 1
    if printf "%s\n" "$core" | grep -q "has_addon = \"t\""; then printf "%s\n" "$2" | single || exit 1; fi
  ' sh "select coalesce(string_agg(name, ' ' order by name), '') as migrations, to_regclass('plan_board.migrations') is not null as has_addon from gtmworks_install.schema_migrations;" "select 'plan-board/'||name as addon from plan_board.migrations order by name;" < "$archive") \
    || fail "Could not read the migrations in $archive. Nothing was changed."
  printf '%s\n' "$read_out" | grep -Eq ': has_addon = "[tf]"' || fail "Could not read the migrations in $archive. Nothing was changed."
  printf '%s\n' "$read_out" | grep -q '1: migrations = "' || fail "Could not read the migrations in $archive. Nothing was changed."
  printf '%s\n' "$read_out" | sed -n 's/.*1: migrations = "\([^"]*\)".*/\1/p' | head -n 1 | tr ' ' '\n' | grep . || true
  printf '%s\n' "$read_out" | sed -n 's/.*: addon = "\([^"]*\)".*/\1/p' || true
}
# A backup a later release made, put back by the release this install runs, would leave that release on a schema and on
# Agents' data it was never built for: a fresh server is installed on the newest stable release, older than a backup of a
# main build. Read before anything stops, as a restore --version reads it. An install that runs no whole release is left
# to install.sh, which takes no restore into one.
refuse_newer_archive() {
  release_ref=$(cat .install-release 2> /dev/null || true)
  [ -n "$release_ref" ] || return 0
  new_stage
  archived=$(archive_migrations "$dir/docker-compose.install.yml")
  carried=$(carried_for "$archived" "$dir/docker-compose.install.yml") || fail "Could not read the migrations of $release_ref. Nothing was changed."
  # What a switch of the pages applied before it went back to this very release (#4495), as in refuse_older.
  [ "$(sed -n 1p "$ahead_file" 2> /dev/null)" != "$release_ref" ] || carried="$carried
$(sed 1d "$ahead_file")"
  missing=$(missing_from "$carried" "$archived" | tr '\n' ' ')
  [ -z "$missing" ] || fail "$archive holds migrations that the release $dir runs does not carry (${missing% }): a later release made it. Nothing was changed. Move this install to that release or a newer one first (gtmworks update, or gtmworks update --channel main for a backup of a main build), then restore it again."
}
confirm() {
  [ "$yes" = no ] || return 0
  [ -t 0 ] || fail "$1 Run it again with --yes to go on. Nothing was changed."
  printf '%s Type yes to go on: ' "$1" >&2
  answer=
  read -r answer < /dev/tty || true
  [ "$answer" = yes ] || fail "Nothing was changed."
}

# The marker `company add` refuses under, held to the end of a restore (#378, C5).
hold_restore() {
  restore_marker=$dir/.install-restore
  exec 8>>"$restore_marker"
  flock -n 8 || fail "Another gtmworks restore is running in $dir: wait for it to finish, then run this again. Nothing was changed."
}
# Whether a file is a copy of the database alone (#4493), as pg_dump marks its own format, and not a full backup.
is_database_copy() { head -c 5 "$1" 2> /dev/null | grep -q '^PGDMP'; }
admin_sql() { compose exec -T db psql -X -q -U supabase_admin -d "$1" -At -v ON_ERROR_STOP=1; }
# A copy of the database put back (#4493, ADR 0057). It is loaded into a new, empty database beside the one that serves,
# with everything running; only one that loaded whole, that this release can run and that names the Companies' Engines
# there are takes the other's place, in one transaction with the app stopped for it. Everything else stays as it is now:
# the stored files, the Agents' own files, the keys. With --version the install then runs that release, as after an
# update that migrated the database.
restored_database=gtmworks_restored
replaced_database=gtmworks_replaced
drop_restored() { printf 'drop database if exists %s with (force);\n' "$restored_database" | admin_sql template1 > /dev/null 2>&1 || true; }
refuse_copy() { drop_restored; fail "$1 Nothing was changed."; }
restore_database() {
  hold_restore
  new_stage
  if [ -n "$version" ]; then
    need_curl
    download_release "$version" "$stage"
    stage_command "$version"
    copy_compose=$stage/docker-compose.install.yml copy_release="gtmworks $version"
  else
    ! unfinished || fail "The files in $dir are not those of the release it runs: an install or update did not finish. Name the release to run the copy on with --version, or repair it first with: gtmworks install. Nothing was changed."
    release_ref=$(cat .install-release)
    copy_compose=$dir/docker-compose.install.yml copy_release='the release this install runs'
  fi
  safety=' The current database is copied first.'
  [ "$backup" = yes ] || safety=' The current database is not copied first (--no-backup).'
  confirm "This replaces the database of the gtmworks install in $dir with the copy in $archive${version:+, and runs gtmworks $version on it}: what went into the database since that copy is not in it.$safety The stored files, the Agents' own files and the keys stay as they are now."
  # An update that failed can leave the database service stopped.
  echo 'select 1;' | admin_sql template1 > /dev/null 2>&1 || compose up -d --wait db > /dev/null 2>&1 \
    || fail 'The database service does not start: see gtmworks status. Nothing was changed.'
  copy_made=
  if [ "$backup" = yes ]; then
    copy_database || fail 'The current database could not be copied, so nothing was changed.'
    say "Copy of the current database: $copy_made"
    prune_copies "$dir/backups" "$copy_made" "$restore_archive"
  fi
  say "Loading the copy into an empty database: gtmworks keeps serving meanwhile..."
  printf '%s\n' "drop database if exists $restored_database with (force);" "drop database if exists $replaced_database with (force);" \
    "create database $restored_database template template0 owner postgres;" | admin_sql template1 > /dev/null \
    || refuse_copy 'Could not make an empty database for the copy: is gtmworks running? See gtmworks status.'
  compose exec -T db pg_restore -U supabase_admin --exit-on-error -d "$restored_database" < "$archive" \
    || refuse_copy "The copy in $archive could not be loaded whole (see above)."
  copied=$(database_migrations "$restored_database") && [ -n "$copied" ] || refuse_copy "Could not read the migrations of the copy in $archive."
  carried=$(carried_for "$copied" "$copy_compose") || refuse_copy "Could not read the migrations of $release_ref."
  missing=$(missing_from "$carried" "$copied" | tr '\n' ' ')
  [ -z "$missing" ] || refuse_copy "$archive holds migrations that $copy_release does not carry (${missing% }): a later release made it. Restore it with that release or a newer one."
  # A Company added or removed since has an Engine and a key that no copy of the database holds (install.sh reads them).
  same=0
  run_installer same-engines "$restored_database" || same=$?
  [ "$same" -ne 75 ] || refuse_copy 'Another install step holds the install lock: run this again once it finishes.'
  [ "$same" -eq 0 ] \
    || refuse_copy "The copy in $archive does not name the same Companies' Engines this install has: a Company was added or removed since. Restore a full backup instead (gtmworks-<date>-<number>.tgz)."
  # What may do what on the database itself is in no copy of its contents.
  printf '%s\n' "select format('grant %s on database $restored_database to %s;', a.privilege_type, case a.grantee when 0 then 'public' else quote_ident(pg_get_userbyid(a.grantee)) end) from pg_database d, aclexplode(d.datacl) a where d.datname='postgres' \\gexec" \
    | admin_sql template1 > /dev/null || refuse_copy "The copy could not be given the database's own grants."
  for service in web worker plan-board auth rest storage; do
    one=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$service") || one=
    [ -z "$one" ] || copy_stopped="$copy_stopped $one"
  done
  # Named on the disk too, for a machine that loses its power here (install.sh start_stopped).
  # shellcheck disable=SC2086 # one container ID per word
  printf '%s\n' connections $copy_stopped > .install-stopped || refuse_copy 'Could not write down the containers that stop for the last step.'
  # shellcheck disable=SC2086 # one container ID per word
  if ! { [ -z "$copy_stopped" ] || docker stop $copy_stopped > /dev/null; } || ! printf '%s\n' 'alter database postgres allow_connections false;' \
    "select pg_terminate_backend(pid, 10000) from pg_stat_activity where datname='postgres';" 'begin;' \
    "alter database postgres rename to $replaced_database;" "alter database $restored_database rename to postgres;" 'commit;' | admin_sql template1 > /dev/null; then
    refuse_copy 'The copy could not take the place of the database that serves (see above).'
  fi
  copy_stopped=
  # The backup a waiting update keeps is of the data from before (#4451, kept_backup).
  rm -f "$waiting_record"
  [ -z "$version" ] || place_release "$stage"
  # What the copy lacks of the release's migrations is applied, and everything stopped above starts again.
  # The Agents are left as they run (#4492): the same release changes nothing of theirs, and the updater says so itself when
  # it puts back an update that touched none (put_back).
  agents_stay=${GTMWORKS_AGENTS_FOLLOW:-}
  [ -n "$version" ] || ! agents_on_their_own || agents_stay=yes
  GTMWORKS_LEAVE_STOPPED=yes GTMWORKS_AGENTS_FOLLOW=$agents_stay run_installer update || fail "The copy is in place, but gtmworks did not start on it: run gtmworks install. The database from before stays in the database service as $replaced_database until the next restore of a copy."
  printf 'drop database if exists %s with (force);\n' "$replaced_database" | admin_sql template1 > /dev/null \
    || say "The database from before could not be removed: it stays in the database service as $replaced_database until the next restore of a copy." >&2
  incomplete=
  stamp_generation || incomplete=yes
  if [ -n "$version" ]; then record_target "$version"; place_command; fi
  own_data
  say "gtmworks${version:+ $version} is running with the database of $archive.${copy_made:+ The database from before is in $copy_made.}"
  [ -z "$incomplete" ] || return 1
}

# The name of a backup in the store is an archive's without its .tgz: gtmworks-<UTC date>T<UTC time>Z-<number>.
names_store_backup() { printf '%s\n' "$1" | grep -Eqx 'gtmworks-[0-9]{8}T[0-9]{6}Z-[0-9]+'; }
# Whether the installer $1 can put a backup of the store back over the data that is here (#5819).
goes_in_place() { grep -q 'restore <name> in-place' "$1" 2> /dev/null; }
# A backup of the store, by its name. One that goes back to the very release it was made on goes back in place, and only what
# differs is downloaded (op_restore). Any other becomes an archive here first (install.sh store fetch), and the restore is of
# that archive, with every check and every version an archive has. It is gone once the restore is over; one that stopped in
# the middle keeps it, since that is what finishes it. A whole one an earlier run left is used again.
fetch_backup() {
  not_restoring
  fetching=$archive archive=$dir/backups/from-store-$archive.tgz
  # A plain restore is into an empty install, which is asked before the download.
  only_empty=
  [ -n "$version" ] || only_empty=empty
  [ -f "$archive" ] || run_installer store fetch "$fetching" "$archive" "$only_empty" || exit 1
}
drop_fetched() {
  case "$archive" in "$dir"/backups/from-store-gtmworks-*.tgz) ;; *) return 0;; esac
  [ ! -s "$dir/$restoring_file" ] || return 0
  case "$(sed -n 1p "$dir/.install-restoring" 2> /dev/null || true)" in ''|restored) rm -f -- "$archive" "$archive.part";; esac
}
op_restore() {
  check_prerequisites
  from_store=
  if names_store_backup "$archive" && [ ! -e "$archive" ]; then
    in_install
    check_project_owner
    [ -n "$(backup_store)" ] || fail "There is no backup archive at $archive, and this install names no backup store. Name the store it is in first: gtmworks backup-store. Nothing was changed."
    if [ -n "$version" ] && goes_in_place "$dir/install.sh"; then from_store=yes; else fetch_backup; fi
  fi
  [ -n "$from_store" ] || case "$archive" in /*) ;; *)
    # backups/<name> also names the install folder's own backups, when this folder holds no such file.
    if [ ! -e "$archive" ] && [ -f "$dir/$archive" ]; then archive=$dir/$archive; else archive=$PWD/$archive; fi;;
  esac
  [ -n "$from_store" ] || [ -f "$archive" ] || fail "There is no backup archive at $archive."
  in_install
  # The archive this restore names is never pruned by the backup's own free-space check below (#1115). A symlink is
  # resolved first, so pruning protects the archive it names, not only the link's name.
  restore_archive=$(readlink -f "$archive" 2> /dev/null) || restore_archive=$archive
  lock_update
  check_project_owner
  switch_settle
  if is_database_copy "$archive"; then restore_database; return; fi
  incomplete=
  # The data a restore puts back is not what a waiting update's backup holds, and this one keeps the data volume, so that
  # backup is never used again (#4451, kept_backup).
  if [ -z "$version" ]; then
    not_restoring
    refuse_newer_archive
    rm -f "$waiting_record"
    run_installer restore "$archive"
    stamp_generation || incomplete=yes
    say "The backup $archive is restored: gtmworks serves it at $(sed -n 's/^APP_ORIGIN=//p' .env.install)."
    [ -z "$incomplete" ] || return 1
    return
  fi
  # Going back to a release: the archive is checked, and the current data backed up, before this install is made anew
  # with that release's files, the archive restored into it, and that release's migrations applied. The agent engine's
  # volume is kept.
  #
  # The whole go-back holds .install-restore (#378, C5): `company add` takes install.sh's lock and refuses while the
  # marker is held, so a Company made between the safety backup below and the replacement is never lost without being in
  # that backup. A plain restore is one installer run under install.sh's own lock and needs no marker.
  hold_restore
  need_curl
  new_stage
  download_release "$version" "$stage"
  stage_command "$version"
  in_place=
  if [ -n "$from_store" ]; then
    # The same check a restore makes of an archive, of both its parts in the store. Its last line names the release it was
    # made on: the settings and the migrations in it are that release's own, so for that release nothing more is asked.
    checked=$(run_installer store check "$archive") || fail "The backup $archive could not be read from the store (the reason is above). Nothing was changed. Once it answers, run: gtmworks restore $(quote "$archive") --version $version"
    if [ "$(printf '%s\n' "$checked" | sed -n 's/^Release: //p' | tail -n 1)" = "$release_ref" ] && goes_in_place "$stage/install.sh"; then
      # The backup taken first below never pushes this one out of the store.
      in_place=yes GTMWORKS_BACKUP_NEEDED=$archive
      export GTMWORKS_BACKUP_NEEDED
    else
      fetch_backup
      restore_archive=$archive
    fi
  fi
  if [ -z "$in_place" ]; then
    check_archive
    check_archive_settings
    archived=$(archive_migrations)
    carried=$(carried_for "$archived" "$stage/docker-compose.install.yml") || fail "Could not read the migrations of $release_ref. Nothing was changed."
    missing=$(missing_from "$carried" "$archived" | tr '\n' ' ')
    [ -z "$missing" ] || fail "$archive holds migrations that gtmworks $version does not carry (${missing% }): a later release made it. Restore it with that release or a newer one. Nothing was changed."
  fi
  first=' The current data is backed up first.'
  # An install whose files are not the release it last ran takes no full backup (install.sh backup), and going back is how
  # its owner gets out of that: what people wrote is saved as a copy of the database.
  copied=
  if unfinished; then copied=yes first=' The database is copied first, and the files written since that backup are saved.'; fi
  [ "$backup" = yes ] || first=' The current data is not backed up first (--no-backup).'
  confirm "This replaces the data of the gtmworks install in $dir (its database, its files, its Agents' memory, conversations and work folders, and .env.install with its keys and settings) with the data in $archive, and runs gtmworks $version on it.$first"
  say "Going back to gtmworks $version with the data of $archive.$first"
  release_images || fail "Could not download every image gtmworks $version runs, so nothing was changed: the reason is above."
  archive_made= ran=
  if [ "$backup" = yes ] && [ -n "$copied" ]; then
    copy_database || fail 'The database could not be copied, so nothing was changed. To go back all the same, and lose what was written since that backup, add --no-backup.'
    archive_made=$copy_made
    say "Copy of the current database: $archive_made"
    ran=$(docker ps -q --filter 'name=^gtmworks-') || ran=
    save_files_since
  elif [ "$backup" = yes ]; then
    take_backup || fail 'The backup of the current data failed, so nothing was changed.'
    say "Backup of the current data: $archive_made"
  fi
  # From here until the archive's data is back this install holds none, or a new and empty one's: what goes back is written
  # down first, so a restore the server's restart cuts off is finished, and never an empty install in its place.
  if ! printf '%s\n' "$archive" "$version" "${GTMWORKS_PUT_BACK:+back}" > "$restoring_file"; then
    # Nothing is replaced yet, and no record has the updater finish this: what the save of the files stopped starts again.
    rm -f "$restoring_file" 2> /dev/null || true
    [ -z "$ran" ] || start_again "$ran"
    fail "Could not write $dir/$restoring_file (most often the disk is full), so nothing was replaced.${ran:+ What the save of the files stopped is started again.}"
  fi
  claim_data
  compose down
  if [ -n "$in_place" ]; then
    # The data stays where it is and becomes the backup's, so what a waiting update kept is no longer a backup of it. What an
    # earlier run of this restore wrote down stays, so nothing starts on data that is half back.
    rm -f "$waiting_record" .install-stopped
  else
    docker volume rm -f gtmworks-install_database gtmworks-install_database-config gtmworks-install_files
    rm -f .install-restoring .install-stopped
  fi
  # The release the install is moving to is this one, whatever an update that did not finish had recorded.
  save_pending "$version" "$stage"
  place_release "$stage"
  if [ -n "$in_place" ]; then go_back_step restore "$archive" in-place
  else
    go_back_step
    go_back_step restore "$archive"
  fi
  rm -f "$restoring_file"
  # The archive may predate migrations $version carries: its update applies them, as an update to it would.
  run_installer update
  # The database this go-back put back is a history of its own, which the install owner's window must tell from a late
  # answer of the one it followed (#3168). A generation that could not be recorded yet is retried, so the go-back goes on.
  stamp_generation || incomplete=yes
  record_target "$version"
  place_command
  own_data
  say "gtmworks $version is running with the data of $archive.${archive_made:+ The data from before is in $archive_made.}"
  [ -z "$incomplete" ] || return 1
}
# The files written since $archive was taken, saved before it is put back over an install that takes no full backup: a
# copy of the database holds none of what the Agents and people wrote into Storage, the Engines and the work folders, and
# the restore replaces all of it. The way back's own record says when its backup began; of another archive the moment is
# not known, so every file is saved. The installer stops everything and leaves it stopped for the restore that follows.
save_files_since() {
  since=0
  [ "$(sed -n 1p "$way_back_file" 2> /dev/null)" != "$archive" ] || since=$(sed -n 3p "$way_back_file")
  case "$since" in ''|*[!0-9]*) since=0;; esac
  written=$dir/backups/written-since-backup-$(date -u +%Y%m%dT%H%M%SZ)-$$
  ( umask 077; mkdir "$written" ) && run_installer save-since "$since" "$written/files.tgz" || {
    rmdir "$written" 2> /dev/null || true
    fail 'The files written since that backup could not be saved, so nothing was changed. To go back all the same, and lose what was written since that backup, add --no-backup.'
  }
  # No file written since leaves no archive.
  if [ -f "$written/files.tgz" ]; then say "The files written since that backup are saved in $written/files.tgz."
  else rmdir "$written"; fi
}
# A restore to a release that was cut off in the middle (op_restore): the archive, the release, and whether it was the updater
# putting back an update that did not come up. The installer keeps its own note of a plain one (.install-restoring).
restoring_file=.gtmworks-restoring
restore_command() { printf 'gtmworks restore %s --version %s --yes --no-backup' "$(quote "$(sed -n 1p "$dir/$restoring_file")")" "$(sed -n 2p "$dir/$restoring_file")"; }
not_restoring() {
  [ ! -s "$dir/$restoring_file" ] || fail "A restore of $dir stopped in the middle, and its data is not back yet. The updater finishes it, or run: $(restore_command). Nothing was changed."
}
# A go-back's installer run that stops leaves gtmworks down until the restore finishes, and its own last line is a tool's
# error (a full disk's `tar: write error`): this says what to do, and where the data from before is.
go_back_step() {
  run_installer "$@" || {
    step_status=$?
    say "The restore did not finish (the reason is above), so gtmworks does not serve until it does. The updater tries again; or put the reason right (a full disk: free space${in_place:+; a store that does not answer: its server or its disk}) and run: $(restore_command).${archive_made:+ The data from before is in $archive_made.}" >&2
    exit "$step_status"
  }
}
# The updater finishes a restore that was cut off, before anything else and with nobody asked: no data of the install is
# there to serve until it does. One that fails is tried again an hour later. Returns 1 when there is none.
restore_again() {
  again=
  if [ -s "$dir/$restoring_file" ]; then again=release
  else case "$(sed -n 1p "$dir/.install-restoring" 2> /dev/null || true)" in '') return 1;; restored) again=start;; *) again=archive;; esac; fi
  # A person's own restore, or an install, is at it.
  flock -n "$update_lock" true || return 0
  tried_at=$(moment_in "$dir/.gtmworks-restore-tried")
  [ -z "$tried_at" ] || [ $(( $(date +%s) - tried_at )) -ge 3600 ] || return 0
  date +%s > "$dir/.gtmworks-restore-tried"
  put_back_was=$(sed -n 3p "$dir/$restoring_file" 2> /dev/null || true)
  log=$dir/.gtmworks-updater.log
  ( umask 077; : > "$log" )
  say "A restore stopped in the middle: the updater finishes it; its output is in $log."
  status=0
  case "$again" in
    release) sh "$dir/gtmworks.sh" --command --dir "$dir" restore "$(sed -n 1p "$dir/$restoring_file")" --version "$(sed -n 2p "$dir/$restoring_file")" --yes --no-backup >> "$log" 2>&1 || status=$?;;
    archive) sh "$dir/gtmworks.sh" --command --dir "$dir" restore "$(sed -n 1p "$dir/.install-restoring")" >> "$log" 2>&1 || status=$?;;
    start) sh "$dir/gtmworks.sh" --command --dir "$dir" install >> "$log" 2>&1 || status=$?;;
  esac
  if [ "$status" -ne 0 ]; then say "The restore did not finish: see $log. The updater tries again in an hour." >&2; return 0; fi
  rm -f "$dir/.gtmworks-restore-tried"
  # It was putting an update back: the install owner reads that the update failed and which version is back.
  [ "$put_back_was" != back ] || updates failed "$(running_version)" install restored interrupted > /dev/null 2>&1 || true
  say 'The restore is finished.'
  return 0
}
# #3168: a restore replaces the database with a snapshot whose attempt can be lower than the one the install owner's
# window follows, so every read of the restored history would look stale to it. The generation is kept here, outside the
# database a restore replaces, and the restore publishes the next one, greater than both the number this host reached and
# the restored row's own, on the restored row: the window then knows the history changed and takes the row's lower
# attempt, even if it read the restored row before the publication. Until the row takes it the number waits in
# .gtmworks-generation-pending and the updater publishes it, so a restore never has to replace the data again. A database
# from before the column has no window to tell and takes no write, and the restore is unchanged.
stamp_generation() {
  # A backup an update took holds that update as one that runs. It does not here, and none was asked for: left so, the
  # updater would tell a restored install that its update failed.
  updates restored > /dev/null 2>&1 || true
  reached=$(cat "$dir/.gtmworks-generation" 2> /dev/null || echo 0)
  case "$reached" in ''|*[!0-9]*) reached=0;; esac
  restored=
  if row=$(updates read 2> /dev/null); then
    IFS='|' read -r _ _ _ _ _ restored <<ROW
$row
ROW
  fi
  case "$restored" in *[!0-9]*) restored=;; esac
  generation=$reached
  [ -z "$restored" ] || [ "$restored" -le "$generation" ] || generation=$restored
  generation=$((generation + 1))
  if ! printf '%s\n' "$generation" > "$dir/.gtmworks-generation"; then
    echo "The restore finished, but the install's generation could not be written: run the install command again." >&2
    return 1
  fi
  publish_generation "$generation"
}
# The generation a restore published onto its row, or one an earlier restore could not: the updater tries it on every run
# (#3168). A database from before the generation column takes no write, and nothing waits.
publish_generation() {
  generation=${1:-$(cat "$dir/.gtmworks-generation-pending" 2> /dev/null || true)}
  case "$generation" in ''|*[!0-9]*) return 0;; esac
  if updates generation "$generation" > /dev/null 2>&1; then
    rm -f "$dir/.gtmworks-generation-pending"
    return 0
  fi
  # A database that has the column but refused the write keeps the number for the updater; one from before it has no
  # window to tell (#3168), and nothing waits. A database that cannot tell keeps the number too.
  column=$(updates generation-column 2> /dev/null) || column=t
  if [ "$column" != t ]; then
    rm -f "$dir/.gtmworks-generation-pending"
    return 0
  fi
  if printf '%s\n' "$generation" > "$dir/.gtmworks-generation-pending"; then
    echo "The restore finished, but its generation could not be recorded yet: the updater records it on its next run, or run gtmworks install." >&2
  else
    echo "The restore finished, but its generation could not be recorded: run the install command again." >&2
  fi
  return 1
}
# A generation an earlier restore could not publish is finished on the updater's next run, under the update lock a
# restore holds, so it can never write an older number over a restore's newer one (#3168).
publish_generation_pending() {
  [ -f "$dir/.gtmworks-generation-pending" ] || return 0
  publish_generation || return 0
}

# A backup into the install's own backups folder keeps its fixed number there after it (#3676); a destination a person
# names is theirs, and never pruned.
op_backup() {
  check_prerequisites
  # A folder is the one of that name where the person stands, as an archive to restore is.
  case "$destination" in ''|/*) ;; *) destination=$PWD/$destination;; esac
  in_install; check_project_owner
  # The files are another release's than the one that runs, which no backup is taken with.
  ! unfinished || fail "An update of $dir did not finish, and no backup is taken until it has. Finish it with: gtmworks install. Then run gtmworks backup again. Nothing was archived."
  [ -z "$destination" ] || { run_installer backup "$destination"; return; }
  if [ -n "$(backup_store)" ]; then take_store_backup; return; fi
  before=$(backup_archives "$dir/backups")
  run_installer backup "$dir/backups"
  # The archive this backup made is the one the folder did not hold before: it stays, whatever its name sorts as.
  made=$(backup_archives "$dir/backups" | grep -Fvx -- "$before" | head -n 1)
  prune_backups "$dir/backups" "$made"
  forget_backup_failure
}

# `gtmworks backup-store` (#5818): the installer asks, from the person's own terminal or from what is piped in, a line for
# each answer.
op_backup_store() {
  check_prerequisites; in_install; check_project_owner
  sh ./install.sh store "${setting:-name}"
}
op_backups() {
  check_prerequisites; in_install
  if [ -n "$(backup_store)" ]; then
    say "In $(backup_store):"
    run_installer store list
  fi
  archives=$(backup_archives "$dir/backups")
  [ -n "$archives" ] || { [ -n "$(backup_store)" ] || say "There is no backup in $dir/backups yet."; return 0; }
  say "On this server, in $dir/backups:"
  printf '%s\n' "$archives" | while IFS= read -r name; do say "$name  $(du -h "$dir/backups/$name" | cut -f1)"; done
}

# The Company commands are the installer's own (#382): get.sh keeps the gtmworks command's options, then hands the rest of
# the line to install.sh, which owns the Engine helpers and the Company scripts. install.sh's own lock serializes it with
# an install or update on this machine. The ownership check of `gtmworks backup` comes first, as it is a check only: one
# machine runs one install, so a command from another folder stops before it changes anything (#378, C5).
# A Company's Engine key and limits live in files a restore replaces and no dump holds, so one added or changed since a
# waiting update's backup ends the use of that backup (#4451, kept_backup).
op_company() {
  check_prerequisites; in_install; check_project_owner
  case "${1:-}" in add|limits) rm -f "$waiting_record";; esac
  run_installer company "$@"
}
# `gtmworks install-owner --email <email>` (#2685, vault gtmworks decision 0179): the install's ownership handed to another
# Administrator, from the server only, as the Company commands are: install.sh owns the script that runs it.
op_install_owner() { check_prerequisites; in_install; check_project_owner; run_installer install-owner --email "$email"; }

op_status() {
  check_prerequisites
  in_install
  say "gtmworks $(recorded | grep . || echo '(unrecorded version)') in $dir: $(cat .install-release 2> /dev/null || echo 'no finished install')"
  if [ -s "$restoring_file" ]; then say "A restore stopped in the middle, and its data is not back yet. The updater finishes it, or run: $(restore_command)"
  else
    case "$(sed -n 1p .install-restoring 2> /dev/null || true)" in
      '') if [ -z "$(pending)" ]; then :
          elif [ -z "$(recorded)" ]; then say "The install of gtmworks $(pending) did not finish: run gtmworks install to finish it."
          else say "An update to gtmworks $(pending) did not finish: run gtmworks install to finish it."; fi;;
      restored) say 'The data of a restore is back, and starting it did not finish. The updater finishes it, or run: gtmworks install';;
      *) say "A restore stopped in the middle, and only a part of its data is back. The updater finishes it, or run: gtmworks restore $(quote "$(sed -n 1p .install-restoring)")";;
    esac
  fi
  backups=$dir/backups
  if [ -d "$backups" ]; then
    count=$(backup_archives "$backups" | wc -l | tr -d ' ')
    size=$(du -sh "$backups/" 2> /dev/null | cut -f1)
    [ -n "$size" ] || size=0
  else
    count=0 size=0
  fi
  store=$(backup_store)
  [ -z "$store" ] || say "Backups go to $store: gtmworks backups lists them."
  [ -n "$store" ] && [ "$count" -eq 0 ] || say "Backups: $count archives, $size in $backups."
  # Whether the install is backed up is a matter of when, not of how many.
  backed_up=$(last_full_backup)
  [ -z "$backed_up" ] || say "The newest full backup was made $(moment "$backed_up"), $(minutes $(( $(date +%s) - backed_up ))) ago."
  copies=$(database_copies "$backups")
  [ -z "$copies" ] || say "Copies of the database alone: $(printf '%s\n' "$copies" | wc -l | tr -d ' '), the newest $(printf '%s\n' "$copies" | head -n 1)."
  [ ! -f .gtmworks-backup-failed ] || say "The last nightly backup failed: see $dir/.gtmworks-backup.log. The last good full backup: $(last_backup_name "$backups" | grep . || echo none)."
  if row=$(updates read 2> /dev/null); then
    IFS='|' read -r button auto _ used _ _ <<ROW
$row
ROW
    automatic=off
    [ "$auto" != t ] || automatic=on
    # An automatic update the updater found due and is holding for a quiet hour (#2889).
    if [ "$auto" = t ] && [ -f .gtmworks-auto-due ]; then
      case "$used" in ''|*[!0-9]*) last='no use recorded';; *) last="last use $(minutes "$used") ago";; esac
      automatic="on, waiting for a quiet hour ($last)"
    fi
    # An update that did not finish (#3411): the updater finishes it in the next quiet hour, so the line says it waits to.
    if [ "$auto" = t ] && unfinished; then
      stopped=$(moment_in .gtmworks-auto-failed)
      if [ -n "$stopped" ]; then automatic="on, waiting to finish the update that stopped $(minutes $(( $(date +%s) - stopped ))) ago"
      else automatic='on, waiting to finish an update that did not finish'; fi
    fi
    say "Update now button: $( [ "$button" = t ] && echo on || echo off). Automatic updates: $automatic."
    if [ "$auto" != t ] && unfinished; then
      if [ -n "$(updater_kind)" ]; then say 'An update did not finish: the updater finishes it in the next quiet hour. To finish it now: Update now, or gtmworks install.'
      else say 'An update did not finish: run gtmworks install to finish it.'; fi
    fi
    ! unfinished || say_way_back
    # Why it waits, as the updater last wrote it (#3096): a person's use, an Engine's live work, an Engine that could not
    # be checked, or the rest of the quiet hour, with any signals that disagree.
    if [ -f .gtmworks-auto-due ] && { [ "$auto" = t ] || unfinished; }; then
      reason=$(sed -n 's/^The automatic update waits for a quiet hour: //p; s/^The automatic update waits: //p' .gtmworks-updater.log 2> /dev/null | tail -n 1)
      [ -z "$reason" ] || say "Why it waits: $reason"
    fi
  fi
  if switch_on; then
    say 'The pages move to each newer version while people and Agents work (gtmworks pages-switch off turns it off).'
    [ -z "$(switch_held)" ] || say "The newest version's pages did not: $(pages_why "$(switch_held)")."
  fi
  if [ -f "$switch_state" ]; then
    kept_open=$(switch_now open)
    case "$(switch_now phase)" in
      kept|retiring) say "The version before is kept beside the one that runs${kept_open:+, for the pages still open of it ($kept_open connections when last looked at)}.";;
      undone) say "The version that was taken back is kept for the pages still open of it.";;
      *) say 'A switch of the pages is under way, or was cut off: the next run of the updater undoes one that was.';;
    esac
  fi
  if [ -s .gtmworks-switches ]; then tail -n 1 .gtmworks-switches | switch_said; fi
  # The Companies whose Agents wait for the version that runs (#4492), as the updater last looked.
  if [ -s "$agents_file" ]; then
    while read -r engine _ _ _ why; do say "The Agents of gtmworks-engine-$engine still run the version before: $(agents_why "$why")."; done < "$agents_file"
  fi
  say "Updater: $(updater_kind | grep . || echo 'not installed, so there is no nightly backup either (run gtmworks install)')"
  # What it left last says whether it runs at all: a timer stops while its user is signed out, and nothing else tells.
  updater_ran=$(stat -c %Y .gtmworks-disks.log 2> /dev/null || true)
  if [ -n "$(updater_kind)" ] && { [ -z "$updater_ran" ] || [ $(( $(date +%s) - updater_ran )) -gt 600 ]; }; then
    since_ran='has not run yet'
    [ -z "$updater_ran" ] || since_ran="last ran $(minutes $(( $(date +%s) - updater_ran ))) ago"
    say "The updater $since_ran, though it is due every minute: until it runs there are no updates and no nightly backup. If it stops when $(id -un) signs out, run: sudo loginctl enable-linger $(id -un)"
  fi
  # The Plan board Add-on's service is in a profile of its own, so compose lists it only when asked: it counts once the
  # install has it, or a board that is down would stand beside "All services are healthy".
  addon_profile=
  if addon_sql "select 'installed' from public.install_addons where version is not null and exists (select 1 from public.company_addons c where c.addon=install_addons.addon and c.turned_on);" 2> /dev/null | grep -q installed; then addon_profile=addons; fi
  services=$(COMPOSE_PROFILES=$addon_profile compose config --services) || fail 'Could not read the install compose file.'
  total=0 unhealthy=
  for service in $services; do
    total=$((total + 1))
    id=$(COMPOSE_PROFILES=$addon_profile compose ps -aq "$service" 2> /dev/null || true)
    if [ -z "$id" ]; then state='not created'
    # Two containers while the version before is kept beside the new one (#4495): both are said when they differ.
    # shellcheck disable=SC2086 # one container ID per word
    else state=$(docker inspect -f '{{.State.Status}}{{if .State.Health}} {{.State.Health.Status}}{{end}}' $id 2> /dev/null || echo unknown); state=$(printf '%s\n' "$state" | sort -u | paste -sd ',' -); fi
    case "$state" in
      'running healthy') shown=healthy;;
      running) shown='healthy (running; it has no health check of its own)';;
      *) shown="NOT HEALTHY: $state"; unhealthy="$unhealthy $service";;
    esac
    printf '%-10s %s\n' "$service" "$shown"
  done
  # The one cause of a stop that no repair helps, and that nothing else here names: the disk of this folder, or the one
  # Docker keeps the database on, with no room left. Docker itself cannot look into a container then, so what follows
  # would read as an app that is down.
  disk_low=
  short=$(disk_short)
  if [ -n "$short" ]; then
    say "The disk of ${short#* } has ${short%% *} MB left. Free space: with too little there is no backup and no update, and when it is full the database stops until there is room."
    [ "${short%% *}" -ge 200 ] || disk_low=yes
  fi
  [ -z "$disk_low" ] || fail "The disk is full.${unhealthy:+ Not healthy:$unhealthy.} Free space on it, and what stopped starts again by itself."
  if [ -z "$unhealthy" ]; then
    compose exec -T web node --input-type=module -e "for(const url of ['http://gateway:8080/api/health','http://gateway:8080/sign-in']) { const response=await fetch(url); console.log(url+' '+response.status); if(response.status!==200) process.exitCode=1; }" < /dev/null \
      || unhealthy=' the app'
    # Every Engine of the install with its Company's work sandbox (#382, #393): a stopped or unhealthy one is named, and
    # status fails.
    run_installer engines || unhealthy="$unhealthy an Engine or a work sandbox"
  fi
  [ -z "$unhealthy" ] || fail "Not healthy:$unhealthy. Repair with: gtmworks install"
  say "All $total services are healthy."
}

# #384, ADR 0018: Claude's sign-in is the Engine's own, run in the Company's Engine on its root profile, which lends it
# to every Agent of the Company. install.sh owns the Engine lookup and the container it runs in, as it does for `company`
# (#378, T4); stdin stays open because the sign-in asks for a pasted code. The ownership check comes first, as for every
# command that names a folder (#378, C5).
op_signin() {
  check_prerequisites
  in_install
  check_project_owner
  sh ./install.sh sign-in "$provider" --company "$company"
}

# Update now and automatic updates (#443, ADR 0058). The web app never controls Docker: an Owner's click only records a
# request in the database (public.install_updates), and the updater, this command run every minute by a systemd user
# timer or cron as the user who installed, reads it and runs `gtmworks update` exactly as a person would, under the same
# lock. The request names nothing: the update always goes to the newest version of the install's own channel. The row is
# read and written here as postgres inside the database container, by one fixed statement per step.
updates() {
  # A result names the attempt of the run that writes it (#3168): an automatic update's result can never land on an
  # install owner's request another run recorded meanwhile. A database from before #3098 has no attempt, and its
  # statements stay as they were.
  v_version= v_stage= v_recovery= v_reason= v_done= v_total= v_unit= v_attempt= v_generation= v_good= v_agents= v_disk=
  if [ "$1" = stage ]; then v_stage=${2:-} v_done=${3:-} v_total=${4:-} v_unit=${5:-}
  elif [ "$1" = updated ] || [ "$1" = current ]; then v_version=${2:-} v_attempt=${3:-}
  elif [ "$1" = failed ]; then v_version=${2:-} v_stage=${3:-} v_recovery=${4:-} v_reason=${5:-} v_attempt=${6:-}
  elif [ "$1" = generation ]; then v_generation=${2:-}
  elif [ "$1" = backup-failed ]; then v_good=${2:-}
  elif [ "$1" = agents-waiting ]; then v_agents=${2:-}
  elif [ "$1" = pages-waiting ]; then v_reason=${2:-}
  elif [ "$1" = ran ]; then v_disk=${2:-}
  else v_version=${2:-} v_stage=${3:-} v_recovery=${4:-} v_reason=${5:-}; fi
  claimed=; [ -z "$v_attempt" ] || claimed=" where attempt=:'attempt'"
  case "$1" in
    # The seconds since a person last acted in the app (#2889), empty when none is recorded, the attempt the row is at
    # (#3168), and the generation its history is (#3168). All are read through the row as JSON so a database from before
    # any column still answers the rest.
    read) sql="select button, auto, state, coalesce(floor(extract(epoch from now() - (to_jsonb(u)->>'used_at')::timestamptz))::bigint::text, ''), coalesce(to_jsonb(u)->>'attempt',''), coalesce(to_jsonb(u)->>'generation','') from public.install_updates u;";;
    button-on|button-off|auto-on|auto-off)
      column=${1%-*} value=false
      [ "${1#*-}" = off ] || value=true
      sql="insert into public.install_updates($column) values($value) on conflict (singleton) do update set $column=excluded.$column;";;
    ignore) sql="update public.install_updates set state='idle', changed_at=now() where state='requested';";;
    # An update that met the install lock held by another install step changed nothing (#1596): a requested one is asked
    # again (an automatic one stays due in its own file).
    requested) sql="update public.install_updates set state='requested', changed_at=now() where state='updating';";;
    updating) sql="update public.install_updates set state='updating', changed_at=now(), auto_checked_at=now();";;
    checked) sql="update public.install_updates set auto_checked_at=now();";;
    # A person's own update or install came up whole, so what the last failed one says is no longer so: which version runs,
    # that it waits to be finished, that it needs a repair.
    settled) sql="update public.install_updates set state='idle', changed_at=now() where state='failed';";;
    restored) sql="update public.install_updates set state='idle', changed_at=now() where state in ('requested','updating');";;
    updated|current) sql="update public.install_updates set state='$1', version=nullif(:'version',''), changed_at=now(), auto_checked_at=now()$claimed;";;
    # A failed update also says the stage it failed in, whether the previous version was kept, put back or could not be
    # confirmed, and a reason code (#3098). Those columns came with #3098: on a database from before it that statement
    # fails alone, and the one after it records the failure as before.
    failed)
      if [ -n "$v_attempt" ]; then
        sql="update public.install_updates set state='failed', version=nullif(:'version',''), changed_at=now(), auto_checked_at=now(), stage=nullif(:'stage',''), stage_done=null, stage_total=null, stage_unit=null, stage_at=now(), recovery=nullif(:'recovery',''), reason=nullif(:'reason','')$claimed;"
      else
        sql="\\set ON_ERROR_STOP off
update public.install_updates set state='failed', version=nullif(:'version',''), changed_at=now(), auto_checked_at=now(), stage=nullif(:'stage',''), stage_done=null, stage_total=null, stage_unit=null, stage_at=now(), recovery=nullif(:'recovery',''), reason=nullif(:'reason','');
\\set ON_ERROR_STOP on
update public.install_updates set state='failed', version=nullif(:'version',''), changed_at=now(), auto_checked_at=now();"
      fi;;
    # The stage an update the install owner asked for is in (#3098), with its count where it has a known total; only while
    # that update runs, so a late write never lands on a later attempt.
    stage) sql="update public.install_updates set stage=:'stage', stage_done=nullif(:'done','')::int, stage_total=nullif(:'total','')::int, stage_unit=nullif(:'unit',''), stage_at=now() where state='updating';";;
    # The install's generation, written onto the row a restore brought back (#3168). A database from before the column
    # fails alone, and the restore itself is untouched.
    generation) sql="update public.install_updates set generation=:'generation';";;
    # Whether the database has the generation column at all (#3168): a release from before it has no window to tell.
    generation-column) sql="select exists(select 1 from information_schema.columns where table_schema='public' and table_name='install_updates' and column_name='generation');";;
    # How the last nightly backup ended (#4493), for the install owner's updates window: when it failed, with when the last
    # good full backup was taken; nothing once a full backup is made. A database from before the columns takes no write.
    backup-failed) sql="update public.install_updates set backup_failed_at=now(), backup_good_at=nullif(:'good','')::timestamptz;";;
    # Which Companies' Agents wait for the version the pages run, and why (#4492), for the same window. A database from
    # before the column takes no write.
    agents-waiting) sql="update public.install_updates set agents_waiting=nullif(:'agents','[]')::jsonb;";;
    # Why the pages of the newest version did not move while people and Agents work (#4495), a code of pages_code's, or
    # nothing. A database from before the column takes no write.
    pages-waiting) sql="update public.install_updates set pages_waiting=nullif(:'reason','') where pages_waiting is distinct from nullif(:'reason','');";;
    # That the updater runs, and the megabytes left on the disk while they are few (#5766), for the same window: every ten
    # minutes, or once what it says of the disk changes. A database from before the columns takes no write.
    ran) sql="update public.install_updates set updater_ran_at=now(), disk_free_mb=nullif(:'disk','')::int, disk_low_at=case when nullif(:'disk','') is not null then coalesce(disk_low_at,now()) end where updater_ran_at is null or updater_ran_at not between now()-interval '10 minutes' and now() or disk_free_mb is distinct from nullif(:'disk','')::int;";;
    backup-good) sql="update public.install_updates set backup_failed_at=null, backup_good_at=null;";;
    *) echo "gtmworks knows no updater step $1." >&2; return 2;;
  esac
  # step names the statement in psql's own log (and to the tests' stand-in for the database); no statement reads it.
  # A stage step's values are its stage, done, total and unit; a result its version and the attempt it names; a failed
  # one its stage, recovery and reason; a generation its number.
  printf '%s\n' "$sql" | compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -v "step=$1" -v "version=$v_version" \
    -v "stage=$v_stage" -v "recovery=$v_recovery" -v "reason=$v_reason" -v "done=$v_done" -v "total=$v_total" -v "unit=$v_unit" \
    -v "attempt=$v_attempt" -v "generation=$v_generation" -v "disk=$v_disk" -v "good=$v_good" -v "agents=$v_agents"
}
# One Company's Agents at a time (#4492, ADR 0058). An update on the main channel can move the pages and leave every
# Engine and work sandbox running. Each Company whose Agents the release changes then takes it by itself, at the first run of
# this updater that finds them idle; a Company that is busy keeps what it runs and holds nobody else.
#
# Which Companies wait is read from the install: an Engine's own file does not have the lines of the release the install
# runs whole (.engines/.release, scripts/install.sh agents_release). Whether its Agents work is asked of the Engine each
# time. This file holds only the update's own times, a line per Company that waits: the Engine's folder, since when, when
# it last failed (0: never), the last night new work was held back for it, and why it waits. It is empty when none does.
agents_file=.gtmworks-agents-waiting
agents_release_file=.engines/.release
# A full backup this recent is the way back for the Agents' own files, which nothing copies before one Company's update.
agents_backup_age=93600
# Whether every Engine runs from files of its own, so that a release can be put in place under them.
agents_on_their_own() {
  own_engines=no
  for file in "$dir"/.engines/*/.env; do
    [ -f "$file" ] || continue
    grep -q '^ENGINE_TEMPLATE=.' "$file" || return 1
    own_engines=yes
  done
  [ "$own_engines" = yes ]
}
# The folder of each Engine that waits, one per line.
agents_waiting() {
  [ -s "$dir/$agents_release_file" ] || return 0
  for file in "$dir"/.engines/*/.env; do
    [ -f "$file" ] || continue
    [ "$(grep -Fxf "$dir/$agents_release_file" "$file" | sort -u | wc -l)" -ne "$(sort -u "$dir/$agents_release_file" | wc -l)" ] || continue
    file=${file%/.env}
    printf '%s\n' "${file##*/}"
  done
}
# When the newest full backup was finished, in seconds, or nothing: the store's on an install that names one (#5819).
last_full_backup() {
  if [ -n "$(backup_store)" ]; then sed -n '1s/^[^ ]* \([0-9][0-9]*\)$/\1/p' "$dir/$store_record" 2> /dev/null || true; return 0; fi
  newest=$(backup_archives "$dir/backups" | head -n 1)
  [ -z "$newest" ] || stat -c %Y "$dir/backups/$newest" 2> /dev/null || true
}
# Whether that one is recent enough to be the way back for the Agents' own files.
recent_full_backup() {
  backup_done=$(last_full_backup)
  [ -n "$backup_done" ] && [ $(( $(date +%s) - backup_done )) -le "$agents_backup_age" ]
}
# Why a Company waits, as gtmworks status says it.
agents_why() {
  case "$1" in
    working) echo 'an Agent is working';;
    backup) echo 'there is no full backup from the last 26 hours';;
    failed) echo 'they did not start on the new version and are tried again within the hour';;
    *) echo 'whether an Agent works could not be read';;
  esac
}
# One look at each Company that waits. Returns 0 when it updated or tried one, as what the updater read is old then.
follow_agents() {
  waiting_agents=$(agents_waiting)
  if [ -z "$waiting_agents" ]; then
    # The last one took the release, by itself or with Update now.
    if [ -s "$dir/$agents_file" ] && updates agents-waiting '[]' > /dev/null 2>&1; then : > "$dir/$agents_file"; fi
    return 1
  fi
  agents_log=$dir/.gtmworks-agents.log
  tried_agents= agents_rows= agents_lines=
  for engine in $waiting_agents; do
    now=$(date +%s)
    since_at=$now failed_at=0 held_on=none
    while read -r one_engine one_since one_failed one_held _; do
      [ "$one_engine" != "$engine" ] || { since_at=$one_since failed_at=$one_failed held_on=$one_held; }
    done <<LINES
$(cat "$dir/$agents_file" 2> /dev/null || true)
LINES
    case "$since_at$failed_at" in *[!0-9]*) since_at=$now failed_at=0;; esac
    # Neither is later than now, unless the clock was ahead then (moment_in).
    [ "$since_at" -le "$now" ] || since_at=$now
    [ "$failed_at" -le "$now" ] || failed_at=0
    why= hold=0
    if [ $((now - failed_at)) -lt 3600 ]; then why=failed
    elif ! recent_full_backup; then why=backup
    else
      engines_look "$engine"
      if [ -n "$busy" ]; then why=working; elif [ -n "$unverified" ]; then why=unread; fi
      # One that has waited 24 hours is tried at the hour the quiet hour's fallback runs at, once a night: new work is held
      # back for up to five minutes while the running work finishes, as a look a minute can always meet some. Work that
      # goes on longer holds it as before.
      if [ "$why" = working ] && [ $((now - since_at)) -ge "$(seconds "${GTMWORKS_UPDATE_FALLBACK_WAIT:-}" 86400)" ] \
        && [ "$(date +%H)" = "$(fallback_hour_now)" ] && [ "$held_on" != "$(date +%Y%m%d)" ]; then
        why= hold=300 held_on=$(date +%Y%m%d)
      fi
    fi
    if [ -z "$why" ]; then
      # Written as failed until its end is known, so one that a restart of the server cuts off pauses too.
      tried_before=$(cat "$dir/$agents_file" 2> /dev/null || true)
      { printf '%s\n' "$tried_before" | grep -v "^$engine " | grep . || true; echo "$engine $since_at $now $held_on failed"; } > "$dir/$agents_file"
      status=0
      ( umask 077; run_installer agents "$engine" "$hold" > "$agents_log" 2>&1 ) || status=$?
      # Another install step holds the lock: nothing was tried.
      if [ "$status" -eq 75 ]; then printf '%s\n' "$tried_before" > "$dir/$agents_file"; return 1; fi
      tried_agents=yes
      if [ "$status" -eq 0 ]; then say "The Agents of gtmworks-engine-$engine run the new version."; continue; fi
      # What the installer's last asking found (install.sh agents_hold), or a start that failed.
      case "$status" in
        "$waits_status") why=working;;
        77) why=unread;;
        *) why=failed failed_at=$(date +%s)
          say "The Agents of gtmworks-engine-$engine did not start on the new version: see $agents_log." >&2;;
      esac
    fi
    agents_lines="$agents_lines$engine $since_at $failed_at $held_on $why
"
    agents_rows="$agents_rows${agents_rows:+,}{\"engine\":\"gtmworks-engine-$engine\",\"why\":\"$why\"}"
  done
  # With none left the file stays as it was for the next run, which clears what the updates window shows.
  if [ -n "$agents_lines" ]; then
    printf '%s' "$agents_lines" > "$dir/$agents_file"
    updates agents-waiting "[$agents_rows]" > /dev/null 2>&1 || true
  elif updates agents-waiting '[]' > /dev/null 2>&1; then : > "$dir/$agents_file"; fi
  [ -n "$tried_agents" ]
}
# The nightly backup (#4493, ADR 0057): a full backup once a night, whether or not anything was updated, by this updater's
# own run, so nothing more is installed on the host. It is due from 03:00 server time until it was made: one missed while
# the server was off is made when it is back. .gtmworks-nightly-backup holds the second the last one began; an install
# with none yet has its first the next night.
nightly_file=.gtmworks-nightly-backup
nightly_due() {
  nightly_hour=$(seconds "${GTMWORKS_BACKUP_NIGHTLY_HOUR:-}" 3)
  # The seconds since that hour last came, from the clock the server shows; an hour written 08 is not octal.
  read -r now hours mins secs <<CLOCK
$(date '+%s %H %M %S' | sed 's/ 0\([0-9]\)/ \1/g')
CLOCK
  nightly_since=$(( (hours * 3600 + mins * 60 + secs - (nightly_hour % 24) * 3600 + 86400) % 86400 ))
  nightly_last=$(moment_in "$dir/$nightly_file")
  if [ -z "$nightly_last" ]; then printf '%s\n' "$now" > "$dir/$nightly_file"; return 1; fi
  [ "$nightly_last" -lt $((now - nightly_since)) ]
}
# It holds the update lock from start to end, so it never runs beside an update, and the installer's lock as any backup
# does. A lock another run holds leaves it due for the next minute: it returns 1, as nothing ran. It never stops an Agent: where Docker cannot hold a container still, a backup by hand stops
# everything for a moment, and this one fails instead (GTMWORKS_BACKUP_NEVER_STOPS, install.sh backup_archive). One that
# failed is made again the next night.
nightly_backup() {
  nightly_log=$dir/.gtmworks-backup.log
  nightly_began=$(date +%s)
  new_stage
  nightly_status=0
  ( flock -n 9 || exit 75
    ( check_project_owner ) > /dev/null 2>&1 || exit 75
    umask 077
    GTMWORKS_BACKUP_NEVER_STOPS=yes; export GTMWORKS_BACKUP_NEVER_STOPS
    if [ -n "$(backup_store)" ]; then take_store_backup && count_store_night; else take_backup; fi > "$nightly_log" 2>&1 ) 9>> "$update_lock" || nightly_status=$?
  rm -rf "$stage"; stage=
  [ "$nightly_status" -ne 75 ] || return 1
  printf '%s\n' "$nightly_began" > "$dir/$nightly_file"
  if [ "$nightly_status" -eq 0 ]; then
    # Written every night, not only after one that failed: a database put back may still hold an older failure.
    updates backup-good > /dev/null 2>&1 || true
    # So may the Companies whose Agents waited then (#4492).
    [ -n "$(agents_waiting)" ] || updates agents-waiting '[]' > /dev/null 2>&1 || true
    say "The nightly backup is made; its output is in $nightly_log."
    return 0
  fi
  nightly_failed
  say "The nightly backup failed: see $nightly_log." >&2
}
nightly_failed() {
  : > "$dir/.gtmworks-backup-failed"
  # When the last good one was taken is in its name, in the store or here: gtmworks-<UTC date>T<UTC time>Z-<pid>.
  updates backup-failed "$(last_backup_name "$dir/backups" | sed -n '1s/^gtmworks-\([0-9T]*Z\)-.*/\1/p')" > /dev/null 2>&1 || true
}
# A night whose backup waits for an update that did not finish, three hours after it was due: told as one that failed, once
# a night, or an install left half updated went on for months with no backup and nobody told. It stays due, so it is made
# once the update is finished, which ends the notice.
nightly_held() {
  [ -z "$(find "$dir/.gtmworks-backup-failed" -mmin -1200 2> /dev/null)" ] || return 0
  ( umask 077; echo 'No nightly backup was made: an update did not finish, and none is taken until it has. The updater finishes it in the next quiet hour. To finish it now: Update now, or gtmworks install' > "$dir/.gtmworks-backup.log" )
  nightly_failed
  say 'The nightly backup waits for the update that did not finish.' >&2
}
# A full backup made after a nightly one that failed, by an update or by hand, ends what the updates window says of it.
forget_backup_failure() {
  [ -f "$dir/.gtmworks-backup-failed" ] || return 0
  rm -f "$dir/.gtmworks-backup-failed"
  updates backup-good > /dev/null 2>&1 || true
}
# Update now's progress (#3098): the stage this update is in, with what it has done of a known total where it has one
# (`report_stage <stage> [done total unit]`). The updater asks for it in GTMWORKS_UPDATE_PROGRESS: `file` writes it to
# .gtmworks-update-progress alone, which the updater reads when the update fails to say where; `row` also writes it on
# the update row, where the install owner's browser reads it. A person's own gtmworks update asks for neither. A write
# that fails changes nothing of the update. The release's installer reports its own stages the same way.
progress_file=.gtmworks-update-progress
report_stage() {
  case "${GTMWORKS_UPDATE_PROGRESS:-}" in file|row) ;; *) return 0;; esac
  printf '%s %s %s %s\n' "$1" "${2:-}" "${3:-}" "${4:-}" > "$dir/$progress_file" 2> /dev/null || true
  [ "$GTMWORKS_UPDATE_PROGRESS" = row ] || return 0
  updates stage "$1" "${2:-}" "${3:-}" "${4:-}" > /dev/null 2>&1 || true
}
# The stage the last update reported, empty when it reported none.
reported_stage() {
  reported=$(sed -n '1s/ .*//p' "$dir/$progress_file" 2> /dev/null || true)
  case "$reported" in download|backup|install|start|check) printf '%s\n' "$reported";; esac
}
# The version running, as the updater reports it: a release's tag, or a main build by its digest.
running_version() {
  if main_ref "$(cat .install-release 2> /dev/null || true)"; then printf 'main@%s\n' "$(sed -n 's/.*@//p' .install-release)"
  else recorded; fi
}
# An Administrator's install or update of an Add-on (#1367, ADR 0045), asked on the Add-ons page: the web app recorded it
# in public.install_addons, and the updater carries it out, as it does Update now. working while the installer builds or
# pulls its image and starts it; then done with the version that runs, current when an update found that version running
# already, or failed once the installer ran under its lock and failed. A request still marked working belongs to an
# updater the machine stopped: it is asked again. An installer that could not take its lock (exit 75) deployed nothing,
# so the request is requested again and waits for the next run (#1596). The run records with working the image the
# install's files pin for it (pinned), and writes its outcome only while the row still names that image: a person's update
# that started another release's Add-on meanwhile keeps its own outcome, its failure included (#3474).
addon_sql() {
  printf '%s\n' "$1" | compose exec -T db psql -X -U postgres -d postgres -At -v ON_ERROR_STOP=1 -v "addon=${2:-}" -v "version=${3:-}" \
    -v "pinned=${4:-}"
}
# The image the install's compose file pins for an Add-on's service; empty when the files carry none.
addon_pin() { sed -n "/^  $1:\$/,/^  [^ ]/s/^    image: //p" docker-compose.install.yml | head -n 1; }
# An Add-on an update left behind (#3429): the update started the new app, then the Add-on its files pin did not start
# (install.sh addons_again marked its row failed), so the one before it still runs, or none does, and the gate tells its
# Companies the Plan board is being updated (lib/plan-board-gate.mjs). Its row is asked again, as a request is, while the
# image the install's files pin is not the image of a healthy container that runs (another image, none running, or the
# pinned one started but not healthy, as the start that failed may have left it); at most once every ten minutes, so an
# image that will not start never holds every run of the updater. A row whose failure was another image's (an older
# release's start, or one from before #3474 that names none) is asked again at once: the files' pin was never tried. A
# row no Company wants is left as it is.
addons_behind() {
  # Its own names: sh has no local variables, and the updater reads image and running after it.
  for behind_addon in plan-board; do
    behind_pin=$(addon_pin "$behind_addon")
    [ -n "$behind_pin" ] || continue
    behind_container=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$behind_addon") || continue
    # Its image and its health, healthy or empty for an image with no health check.
    behind_state=
    if [ -n "$behind_container" ]; then
      # shellcheck disable=SC2086 # one container ID per word
      behind_state=$(docker inspect --format '{{.Config.Image}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' $behind_container | head -n 1) || continue
    fi
    case "$behind_state" in "$behind_pin "|"$behind_pin healthy") continue;; esac
    addon_sql "update public.install_addons set state='requested', changed_at=now() where addon=:'addon' and state='failed'
      and (pinned is distinct from :'pinned' or changed_at < now() - interval '10 minutes')
      and exists(select 1 from public.company_addons c where c.addon=:'addon' and c.turned_on);" "$behind_addon" '' "$behind_pin" > /dev/null 2>&1 || true
  done
}
addon_requests() {
  # A person's own update or install holds the update lock: every request waits for the next run, as an update does.
  flock -n "$update_lock" true || return 0
  # Two Plan boards while the version before is kept beside the new one (#4495): starting the service would take one away.
  [ -z "$(switch_now new_board)" ] || return 0
  # A request no Company wants any more (each removed it while it waited) is dropped, not carried out.
  addon_sql "update public.install_addons i set state='idle', changed_at=now() where state in ('requested','working')
    and not exists(select 1 from public.company_addons c where c.addon=i.addon and c.turned_on);" > /dev/null 2>&1 || return 0
  addons_behind
  # The keys alone, one word each: a main build's version holds spaces (0.4.0 (main a1b2c3d), #3410), so it is read apart.
  waiting=$(addon_sql "select addon from public.install_addons where state in ('requested','working') order by addon;" 2> /dev/null) || return 0
  for addon in $waiting; do
    case "$addon" in plan-board) ;; *) continue;; esac
    was=$(addon_sql "select coalesce(version,'') from public.install_addons where addon=:'addon';" "$addon" 2> /dev/null) || return 0
    request_pin=$(addon_pin "$addon")
    addon_sql "update public.install_addons set state='working', pinned=nullif(:'pinned',''), changed_at=now() where addon=:'addon';" "$addon" '' "$request_pin" > /dev/null || return 0
    log=$dir/.gtmworks-addon.log
    ( umask 077; : > "$log" )
    say "The updater installs the $addon Add-on; its output is in $log."
    status=0
    run_installer addon "$addon" >> "$log" 2>&1 || status=$?
    if [ "$status" -eq 75 ]; then
      addon_sql "update public.install_addons set state='requested', changed_at=now() where addon=:'addon' and pinned is not distinct from nullif(:'pinned','');" \
        "$addon" '' "$request_pin" > /dev/null || true
      say "Another install step holds the install lock: the $addon Add-on waits for the next run of the updater."
      return 0
    fi
    # The image the installer started, read under its lock (scripts/install.sh, Pinned:): the outcome is that run's. An
    # installer from before #3474 prints none, and the one read before it ran stands.
    started=$(sed -n 's/^Pinned: //p' "$log" | tail -n 1)
    [ -z "$started" ] || request_pin=$started
    # The version that runs: X.Y.Z, and for a main build the build after it (scripts/install.sh addon_up, #3410).
    if [ "$status" -eq 0 ] && now=$(tail -n 1 "$log") && printf '%s\n' "$now" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+( \(main [0-9a-f]{7}\))?$'; then
      if [ "$now" = "$was" ]; then outcome=current; else outcome=done; fi
      addon_sql "update public.install_addons set state='$outcome', version=:'version', changed_at=now()
        where addon=:'addon' and pinned is not distinct from nullif(:'pinned','');" "$addon" "$now" "$request_pin" > /dev/null || true
      say "The $addon Add-on runs, version $now."
    else
      addon_sql "update public.install_addons set state='failed', changed_at=now() where addon=:'addon' and pinned is not distinct from nullif(:'pinned','');" \
        "$addon" '' "$request_pin" > /dev/null || true
      say "The $addon Add-on could not be installed: see $log." >&2
    fi
  done
}
# What each Engine is running now, asked through the pinned Engine's own live work report (#3096): inside the Engine,
# as its own user, Hermes's own client of the gateway's owner-only control socket (gateway/control_socket.py) asks
# identify, then the active-work verb with no profile, so every profile and Company the gateway serves is counted with
# its delegations (gateway/run_active_work_verb.py), then identify again, so an answer from a gateway that changed
# meanwhile is known. Nothing leaves the Engine but its home, the gateway's identity and the work's kinds and counts:
# never its goals or sessions. Its private Conversations run in its other process, whose management listener is asked for its
# own idle proof beside it (#4492). Each step has its own deadline, and so has the whole. An Engine whose container does not
# run prints stopped; one that does not answer prints nothing, which is no proof of idle (scripts/engines-busy.mjs).
engine_live_probe='import json, os, re, sys, urllib.request
sys.path.insert(0, "/opt/hermes")
from pathlib import Path
from gateway.control_socket import query_gateway_control
home = Path(os.environ.get("HERMES_HOME") or "/opt/data").resolve()
def who():
    answer = query_gateway_control(home, "identify", timeout=3)
    return {k: answer.get(k) for k in ("kind", "pid", "start_time", "hermes_home")} if isinstance(answer, dict) else None
before = who()
work = query_gateway_control(home, "active-work", timeout=8)
after = who()
summary = None
if isinstance(work, dict):
    units = work.get("active_work")
    kinds = None
    if isinstance(units, list):
        kinds = {}
        for unit in units:
            kind = unit.get("kind") if isinstance(unit, dict) else None
            kind = kind if isinstance(kind, str) and re.fullmatch("[a-z_]{1,32}", kind) else "other"
            kinds[kind] = kinds.get(kind, 0) + 1
    summary = {"pid": work.get("pid"), "active_agents": work.get("active_agents"), "kinds": kinds}
def conversations():
    try:
        from importlib.util import module_from_spec, spec_from_file_location
        spec = spec_from_file_location("listener", "/etc/hermes/listener-address.py")
        listener = module_from_spec(spec)
        spec.loader.exec_module(listener)
        request = urllib.request.Request("http://%s:9119/api/health/idle" % listener.install_network_address(),
                                         headers={"Authorization": "Bearer " + os.environ["HERMES_DASHBOARD_SESSION_TOKEN"]})
        with urllib.request.urlopen(request, timeout=8) as answer:
            return {"idle": json.loads(answer.read()).get("idle")}
    except (Exception, SystemExit):
        return None
print(json.dumps({"home": str(home), "before": before, "work": summary, "after": after, "management": conversations()}))'
bounded() { if command -v timeout > /dev/null 2>&1; then timeout 30 "$@"; else "$@"; fi; }
# Only a container Docker names exited, created or dead is stopped; one Docker could not be asked about, or that is
# restarting, may run again at any moment, so its answer, like a running one's that did not come, is nothing.
engine_live() {
  state=$(docker inspect -f '{{.State.Status}}' "$1" 2> /dev/null) || return 0
  case "$state" in
    running*|paused*) printf '%s\n' "$engine_live_probe" | bounded docker exec -i -u hermes "$1" /opt/hermes/.venv/bin/python - 2> /dev/null | tail -n 1 | tr -d '\t' || true;;
    exited*|created*|dead*) echo stopped;;
  esac
}
# The Engines of the install that hold an automatic update (#2119, #3096), decided inside the web container, which
# reaches every Engine's own network, from each Engine's live answer and its own GET /health/detailed with its key.
# Prints the Engines with work running on one line, then those whose work could not be known after "Unverified: ", then
# the signals that disagree after "Note: " (scripts/engines-busy.mjs). An Engine that is stopped holds nothing: an
# update cannot cut work on an Engine that is down. With an Engine's folder named, that one is asked alone (#4492).
engines_busy() {
  asked_engine=${1:-*} # shellcheck disable=SC2086 # the pattern is the loop's own
  # Every Engine is asked at once, each in its own process, so a check that waits out its deadline does not hold the
  # others; each answer waits under its Engine's own name in a folder of the updater's own, which holds no key: the
  # keys stay in this process and reach the app through its pipe alone. An Engine with no answer there (its folder came
  # after the first look) is asked no more and reads as not answering. Without that folder each Engine is asked in turn.
  answers=$( umask 077; mktemp -d "${TMPDIR:-/tmp}/gtmworks-engines.XXXXXX" 2> /dev/null ) || answers=
  if [ -n "$answers" ]; then
    for file in "$dir"/.engines/$asked_engine/.env; do
      [ -f "$file" ] || continue
      name=$(sed -n 's/^ENGINE_NAME=//p' "$file")
      case "$name" in ''|*/*|.*) continue;; esac
      engine_live "$name" > "$answers/$name" &
    done
    wait
  fi
  asked=$(for file in "$dir"/.engines/$asked_engine/.env; do
      [ -f "$file" ] || continue
      name=$(sed -n 's/^ENGINE_NAME=//p' "$file")
      key=$(sed -n 's/^ENGINE_KEY=//p' "$file")
      [ -n "$name" ] && [ -n "$key" ] || continue
      case "$name" in */*|.*) live=;; *) if [ -n "$answers" ]; then live=$(cat "$answers/$name" 2> /dev/null || true); else live=$(engine_live "$name"); fi;; esac
      printf '%s\t%s\t\t%s\n' "$name" "$key" "$live"
    done)
  [ -z "$answers" ] || rm -rf "$answers"
  if ! printf '%s\n' "$asked" | compose exec -T web node scripts/engines-busy.mjs 2> /dev/null; then
    # The app that reads the answers did not answer: no Engine that runs is known to be idle.
    tab=$(printf '\t')
    names=$(printf '%s\n' "$asked" | while IFS= read -r line; do
      [ -z "$line" ] || [ "${line##*"$tab"}" = stopped ] || printf 'Engine %s: the app did not answer to read its check\n' "${line%%"$tab"*}"
    done | paste -sd ';' - | sed 's/;/; /g')
    [ -z "$names" ] || printf 'Unverified: %s\n' "$names"
  fi
}
# What engines_busy found, as the updater reads it: $busy names the Engines with work running, $unverified those that
# could not be known, and $engines_note the signals that disagree; $holding is set when either of the first two is. $1
# names one Engine's folder, or none for them all.
engines_look() {
  looked=$(engines_busy "${1:-}")
  busy=$(printf '%s\n' "$looked" | grep -v '^Unverified: ' | grep -v '^Note: ' | head -n 1 || true)
  unverified=$(printf '%s\n' "$looked" | sed -n 's/^Unverified: //p' | head -n 1)
  engines_note=$(printf '%s\n' "$looked" | sed -n 's/^Note: //p' | head -n 1)
  holding=$busy$unverified
  # What holds the 24-hour fallback: work an Engine reports live, or an Engine not checked live whose saved count says
  # an Agent works. An Engine that answers neither way (its gateway down, its container paused) holds the quiet hour,
  # never the fallback, so no Engine can hold the install's updates for good (ADR 0058).
  fallback_holding=$busy
  case "$unverified" in *'its saved count says '*) fallback_holding=$busy$unverified;; esac
}
# The hour of the 24-hour fallback in two digits, as `date +%H` writes it (08), read in base ten and not as an octal number.
fallback_hour_now() {
  fb_hour=$(seconds "${GTMWORKS_UPDATE_FALLBACK_HOUR:-}" 4 | sed 's/^0*\([0-9]\)/\1/')
  printf '%02d' "$((fb_hour % 24))"
}
# A whole number of seconds from the environment (tests shorten the waits), or the default.
seconds() { case "$1" in ''|*[!0-9]*) echo "$2";; *) echo "$1";; esac; }
# The moment a file of the updater's holds on its first line, in seconds, or nothing. One later than now was written while
# the server's clock was ahead, as a machine's may be before it has asked the time: it counts as none, or the nightly
# backup, the quiet hour and the pause after a failed update would all wait for that day to come.
moment_in() {
  held_moment=$(sed -n '1s/^\([0-9][0-9]*\)$/\1/p' "$1" 2> /dev/null || true)
  [ -z "$held_moment" ] || [ "$held_moment" -gt "$(date +%s)" ] || printf '%s\n' "$held_moment"
}
minutes() {
  if [ "$1" -lt 7200 ]; then echo "$(( $1 / 60 )) minute$( [ $(( $1 / 60 )) -eq 1 ] || echo s)"
  else echo "$(( $1 / 3600 )) hours $(( $1 % 3600 / 60 )) minute$( [ $(( $1 % 3600 / 60 )) -eq 1 ] || echo s)"; fi
}
# Whether the channel may hold a version newer than the one running (#2889). The updater asks every minute while the
# install is quiet, so it reads the channel's own image tag (main, or stable, which the release workflow moves to the
# newest stable release), never GitHub's API, which answers a machine without a token 60 times an hour. It reads only the
# digest the tag names (#3064): an update that then waits for an Agent downloaded nothing, so a tag that moves while it
# waits leaves no image behind. Where the registry cannot be asked that way the tag is pulled, as before #3064, and the
# image recorded for the clean-up. A digest an automatic update already found nothing newer behind is not asked about
# again (1). A tag that cannot be read (2) is no news, and leaves an update already due as it was. Test releases
# (GTMWORKS_RELEASES) have no tag to read: every run asks the update itself.
newer_out() {
  [ -z "$releases" ] || return 0
  if [ "$(recorded)" = main ]; then tag=main; else tag=stable; fi
  probed=$(tag_digest "$image:$tag")
  if [ -z "$probed" ]; then
    pull_moving -q "$image:$tag" > /dev/null 2>&1 || return 2
    probed=$(docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "$image:$tag" 2> /dev/null \
      | sed -n "s#^$image@\(sha256:[a-f0-9]\{64\}\)\$#\1#p" | head -n 1)
  fi
  [ -n "$probed" ] && [ "$probed" != "$(sed -n 's/.*@//p' .install-release 2> /dev/null)" ] \
    && [ "$probed" != "$(cat "$checked_file" 2> /dev/null || true)" ]
}
# The updater's log keeps the last update's output and, below it, one line saying why an automatic update waits.
wait_line() {
  ( umask 077; { grep -v '^The automatic update waits' "$log" 2> /dev/null || true; printf '%s\n' "$1"; } > "$log.next" ) && mv -f "$log.next" "$log"
  say "$1"
}
# An automatic update waits for a quiet hour (#2889, ADR 0058): 60 minutes in a row with no person's action in the app
# (the database's used_at, which the app moves) and no Engine with an Agent working (each run asks, and keeps the time it
# last saw one, or began watching). While quiet, each run installs whatever is newer, so versions published one after another go in on the
# runs after them, with no hourly gap. An update due for 24 hours with no quiet hour runs at 04:00, server time, once no
# Agent is working, and never within 5 minutes of a person's action. Returns 0 when the update runs now.
# Whether an Agent is working now, and the time one was last seen working; a watch just begun (automatic updates turned
# on) counts from now, so the Engines are seen idle for the whole hour before it counts as quiet. An Engine whose work
# could not be known counts as working (#3096): only the Engines' own live answers, run after run, make the hour quiet.
look_quiet() {
  engines_look
  [ -z "$holding" ] && [ -n "$(moment_in "$busy_file")" ] || date +%s > "$busy_file"
}
auto_due() {
  now=$(date +%s)
  quiet_wait=$(seconds "${GTMWORKS_UPDATE_QUIET_WAIT:-}" 3600)
  fallback_wait=$(seconds "${GTMWORKS_UPDATE_FALLBACK_WAIT:-}" 86400)
  fallback_hour=$(fallback_hour_now)
  look_quiet
  # For an hour after a failed automatic update nothing is asked (ADR 0058's pause after one failure).
  failed_at=$(moment_in "$failed_file")
  if [ -n "$failed_at" ] && [ $((now - failed_at)) -lt 3600 ]; then return 1; fi
  out=0
  # An update that did not finish is due whatever the channel holds (#3411): it finishes the release it began.
  [ -n "$repair" ] || newer_out || out=$?
  # Nothing newer ends a wait; a registry that does not answer this minute does not restart the 24 hours.
  [ "$out" -ne 1 ] || rm -f "$due_file"
  [ "$out" -eq 0 ] || return 1
  # The pull can take minutes: a person who acted or an Agent that started meanwhile is seen before the update begins.
  look_quiet
  last_use || return 1
  since=$(moment_in "$due_file")
  if [ -z "$since" ]; then since=$now; printf '%s\n' "$now" > "$due_file"; fi
  # The pages first, whoever works (#4495). What holds them leaves the update to the quiet hour below, but for three: a build
  # that failed its checks, which nothing installs until the channel has a newer one or a day has passed, one that is not
  # proved to be the published one, and pages of the version kept beside that are still open, as that version goes only once
  # nobody is connected to it.
  if switch_due; then pages_switch=yes pages_alone=yes; return 0; fi
  case "$switch_code" in failed|open|unproven) wait_line "The automatic update waits: $(pages_why "$switch_code")."; return 1;; esac
  busy_at=$(moment_in "$busy_file")
  person_quiet=yes agents_quiet=yes
  # The app writes the time of use at most once a minute, so a person may have acted up to a minute after it: each wait
  # on a person's use is a minute longer than it reads.
  [ -z "$used" ] || [ "$used" -ge $((quiet_wait + 60)) ] || person_quiet=
  [ $((now - busy_at)) -ge "$quiet_wait" ] || agents_quiet=
  [ -z "$person_quiet" ] || [ -z "$agents_quiet" ] || return 0
  # Agents that work, or worked within the hour, hold only what touches them (#4492): the pages go first when the release
  # allows it, which update_to asks its installer. One that said no is not asked again before the quiet hour.
  pages_first=
  if [ -z "$repair" ] && [ "$(recorded)" = main ] && agents_on_their_own && [ "$probed" != "$(cat "$dir/$together_file" 2> /dev/null || true)" ]; then pages_first=yes; fi
  if [ -n "$person_quiet" ] && [ -n "$pages_first" ]; then pages_alone=yes; return 0; fi
  overdue=
  if [ $((now - since)) -ge "$fallback_wait" ]; then
    if [ "$(date +%H)" = "$fallback_hour" ] && { [ -z "$fallback_holding" ] || [ -n "$pages_first" ]; } && { [ -z "$used" ] || [ "$used" -ge 360 ]; }; then
      fallback=yes
      [ -z "$fallback_holding" ] || pages_alone=yes
      return 0
    fi
    overdue=" It has waited $(minutes $((now - since))), so it runs at $fallback_hour:00 once no Agent is working."
  fi
  # Why, in the words of what holds it (#3096): a person's use, work an Engine reports live, an Engine whose work could
  # not be known, or the rest of the hour the Engines must still be seen idle; and any signals that disagree.
  if [ -n "$pages_first" ]; then why_waiting="someone used gtmworks $(minutes "$used") ago"
  elif [ -n "$busy" ]; then why_waiting="an Agent is working ($busy)"
  elif [ -n "$unverified" ]; then why_waiting="an Engine's work could not be checked ($unverified)"
  elif [ -z "$person_quiet" ]; then why_waiting="someone used gtmworks $(minutes "$used") ago"
  else why_waiting="the Engines have been idle for $(minutes $((now - busy_at))), $(minutes $((quiet_wait - (now - busy_at)))) to go"; fi
  [ -z "$engines_note" ] || why_waiting="$why_waiting. Signals that disagree: $engines_note"
  [ -z "$switch_code" ] || why_waiting="$why_waiting. The pages did not go first: $(pages_why "$switch_code")"
  wait_line "The automatic update waits for a quiet hour: $why_waiting.$overdue"
  return 1
}

# #3503: the host Updater's eligibility decision for the designated automatic main install. The designation is a private
# host-side marker in the install owner's state folder (never a web setting, client header or environment from the app):
#   schema=1
#   install=<canonical install folder>
#   host=<this machine's /etc/machine-id>
# Unknown hosts and other installs are denied. The decision itself runs in the published target image, which carries
# lib/update-eligibility.mjs and scripts/update-decision.mjs, with facts the host gathered; it never sees a client header.
designation_marker() {
  printf '%s/gtmworks/designated-main' "${XDG_STATE_HOME:-${HOME:-/nonexistent}/.local/state}"
}
json_escape() { printf '%s' "$1" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n' ' '; }
pin_in_compose() { sed -n "/^  $2:\$/,/^  [^ ]/s/^    image: //p" "$1" 2> /dev/null | head -n 1; }
# One running component's identity, as JSON: Docker's container id, image id, image reference, state and health. A
# container that cannot be inspected is unknown, never assumed healthy.
component_json() {
  cid=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$1" 2> /dev/null | head -n 1) || cid=
  if [ -z "$cid" ]; then printf 'null'; return; fi
  state=$(docker inspect --format '{{.Id}}|{{.Image}}|{{.Config.Image}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$cid" 2> /dev/null) || state=
  if [ -z "$state" ]; then printf '{"known":false}'; return; fi
  old_ifs=$IFS
  IFS='|'
  # shellcheck disable=SC2086 # five fields, an empty health kept by the trailing delimiter
  set -- $state
  IFS=$old_ifs
  printf '{"known":true,"containerId":"%s","imageId":"%s","configImage":"%s","status":"%s","health":"%s"}' \
    "$(json_escape "${1:-}")" "$(json_escape "${2:-}")" "$(json_escape "${3:-}")" "$(json_escape "${4:-}")" "$(json_escape "${5:-}")"
}
running_json() {
  printf '{"web":%s,"worker":%s,"plan-board":%s}' "$(component_json web)" "$(component_json worker)" "$(component_json plan-board)"
}
# An image's local id, platform and OCI config, in the globals ii_id, ii_osarch and ii_config.
image_info() {
  ii_id= ii_osarch= ii_config=null
  info=$(docker image inspect --format '{{.Id}}|{{.Os}}/{{.Architecture}}|{{json .Config}}' "$1" 2> /dev/null) || return 1
  ii_id=${info%%|*}
  rest=${info#*|}
  ii_osarch=${rest%%|*}
  ii_config=${rest#*|}
}
image_config_json() { printf '{"osArch":"%s","config":%s}' "$(json_escape "$ii_osarch")" "$ii_config"; }
# Pull a digest-pinned artifact only when Docker does not already hold it. Nothing is pulled while waiting for a quiet
# hour: this runs only when the updater is ready to update.
have_image() {
  docker image inspect --format '{{.Id}}' "$1" > /dev/null 2>&1 && return 0
  docker pull "$1" > /dev/null 2>&1
}
# Run the artifact manifest script (extracted from the published target image) inside one image/container. It reads its
# own working directory, so the same script works in the app (/app) and Add-on (/addon) images.
artifact_manifest() {
  docker run --rm -i --entrypoint node "$1" --input-type=module - < "$elig_dir/update-artifacts.mjs" > "$2" 2> /dev/null \
    && [ -s "$2" ]
}
# Decide whether the designated automatic main install may advance to the published main digest $1. $2 is yes when the
# target was read from the moving main tag (the normal automatic path) and no for a repair of an exact digest already on
# disk. Sets eligibility_decision, eligibility_proof_value, eligibility_target_ref, eligibility_target_digest,
# eligibility_code and eligibility_reason; returns 0 only for an eligible decision.
eligibility_gate() {
  elig_expected=$1
  elig_tag_checked=$2
  eligibility_decision=hold eligibility_code=missing-evidence eligibility_reason='the eligibility decision did not run'
  eligibility_proof_value= eligibility_target_ref= eligibility_target_digest=$elig_expected
  if [ "$elig_tag_checked" = yes ]; then elig_reference=main; else elig_reference=$elig_expected; fi
  if [ -z "$elig_expected" ]; then
    eligibility_code=missing-evidence eligibility_reason='the published main build to update to cannot be read'
    return 1
  fi
  elig_dir=$(mktemp -d "$dir/.gtmworks-eligibility.XXXXXX" 2> /dev/null) || { elig_dir=; eligibility_reason='the eligibility folder could not be made'; return 1; }
  target_ref=$image:main@$elig_expected
  if ! have_image "$target_ref"; then
    eligibility_code=missing-evidence eligibility_reason="the published main image $target_ref cannot be downloaded"
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! docker run --rm --entrypoint cat "$target_ref" /app/scripts/update-artifacts.mjs > "$elig_dir/update-artifacts.mjs" 2> /dev/null || [ ! -s "$elig_dir/update-artifacts.mjs" ]; then
    eligibility_code=missing-evidence eligibility_reason='the published target image carries no artifact verifier'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! docker run --rm --entrypoint cat "$target_ref" /app/release-source/plan-board-image > "$elig_dir/target-pin" 2> /dev/null || [ ! -s "$elig_dir/target-pin" ]; then
    eligibility_code=mismatched-pin eligibility_reason='the published target image pins no Plan board Add-on digest'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  target_pin=$(tr -d '\r\n' < "$elig_dir/target-pin")
  addon_cid=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=plan-board 2> /dev/null | head -n 1) || addon_cid=
  if [ -z "$addon_cid" ]; then
    eligibility_code=unknown-running-state eligibility_reason='the running Plan board component is unknown'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  addon_image_id=$(docker inspect --format '{{.Image}}' "$addon_cid" 2> /dev/null) || addon_image_id=
  if [ -z "$addon_image_id" ]; then
    eligibility_code=unknown-running-state eligibility_reason='the running Plan board image is unknown'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  elig_platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}' 2> /dev/null) || elig_platform=
  if [ -z "$elig_platform" ]; then
    eligibility_code=wrong-platform eligibility_reason='this host platform cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! compose exec -T web node --input-type=module - < "$elig_dir/update-artifacts.mjs" > "$elig_dir/current.json" 2> /dev/null || [ ! -s "$elig_dir/current.json" ]; then
    eligibility_code=missing-evidence eligibility_reason='the running app artifact manifest cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! artifact_manifest "$target_ref" "$elig_dir/target.json"; then
    eligibility_code=missing-evidence eligibility_reason='the target app artifact manifest cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! artifact_manifest "$addon_image_id" "$elig_dir/current-addon.json"; then
    eligibility_code=missing-evidence eligibility_reason='the running Add-on artifact manifest cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! have_image "$target_pin"; then
    eligibility_code=mismatched-pin eligibility_reason="the pinned Plan board image $target_pin cannot be downloaded"
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  if ! artifact_manifest "$target_pin" "$elig_dir/target-addon.json"; then
    eligibility_code=missing-evidence eligibility_reason='the target Add-on artifact manifest cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  running_json > "$elig_dir/running.json"
  current_release_ref=$(cat "$dir/.install-release" 2> /dev/null || true)
  if ! image_info "$current_release_ref"; then
    eligibility_code=unknown-running-state eligibility_reason='the running app image configuration cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  current_app_id=$ii_id
  current_app_config=$(image_config_json)
  if ! image_info "$target_ref"; then
    eligibility_code=missing-evidence eligibility_reason='the target app image configuration cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  target_app_id=$ii_id
  target_app_config=$(image_config_json)
  if ! image_info "$addon_image_id"; then
    eligibility_code=unknown-running-state eligibility_reason='the running Add-on image configuration cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  current_addon_config=$(image_config_json)
  if ! image_info "$target_pin"; then
    eligibility_code=missing-evidence eligibility_reason='the target Add-on image configuration cannot be read'
    rm -rf "$elig_dir"; elig_dir=; return 1
  fi
  target_addon_id=$ii_id
  target_addon_config=$(image_config_json)
  # Assemble the input with the four image configs read above (write_eligibility_input uses the last image_info for
  # target; the other three are inserted explicitly here).
  marker_text=$(cat "$(designation_marker)" 2> /dev/null || true)
  install_real=$(cd "$dir" && pwd -P 2> /dev/null || printf '%s' "$dir")
  machine_id=$(cat /etc/machine-id 2> /dev/null || cat /var/lib/dbus/machine-id 2> /dev/null || true)
  current_pin=$(addon_pin plan-board)
  attempt_json=${attempt:-null}; case "$attempt_json" in ''|*[!0-9]*) attempt_json=null;; esac
  generation_json=${generation:-null}; case "$generation_json" in ''|*[!0-9]*) generation_json=null;; esac
  {
    printf '{\n'
    printf '  "designation":{"markerText":"%s","installDir":"%s","machineId":"%s"},\n' "$(json_escape "$marker_text")" "$(json_escape "$install_real")" "$(json_escape "$machine_id")"
    printf '  "platform":"%s",\n' "$(json_escape "$elig_platform")"
    printf '  "attempt":%s,\n' "$attempt_json"
    printf '  "generation":%s,\n' "$generation_json"
    printf '  "remote":{"repository":"%s","api":"https://api.github.com","raw":"https://raw.githubusercontent.com","registry":"https://ghcr.io","image":"%s"},\n' "$(json_escape "$repository")" "$(json_escape "$image")"
    printf '  "current":{"release":"%s","composePin":"%s","imageId":"%s","imageConfig":%s,"artifacts":' "$(json_escape "$current_release_ref")" "$(json_escape "$current_pin")" "$(json_escape "$current_app_id")" "$current_app_config"
    cat "$elig_dir/current.json"
    printf ',"addonImageConfig":%s,"addonArtifacts":' "$current_addon_config"
    cat "$elig_dir/current-addon.json"
    printf ',"running":'
    cat "$elig_dir/running.json"
    printf '},\n'
    printf '  "target":{"expectedDigest":"%s","reference":"%s","tagChecked":%s,"imageId":"%s","imageConfig":%s,"artifacts":' \
      "$(json_escape "$elig_expected")" "$(json_escape "$elig_reference")" "$([ "$elig_tag_checked" = yes ] && echo true || echo false)" "$(json_escape "$target_app_id")" "$target_app_config"
    cat "$elig_dir/target.json"
    printf ',"addonImageId":"%s","addonImageConfig":%s,"addonArtifacts":' "$(json_escape "$target_addon_id")" "$target_addon_config"
    cat "$elig_dir/target-addon.json"
    printf '}\n}\n'
  } > "$elig_dir/input.json"
  status=0
  docker run --rm -i "$target_ref" node /app/scripts/update-decision.mjs decide < "$elig_dir/input.json" > "$elig_dir/decision.json" 2> /dev/null || status=$?
  if [ "$status" -ne 0 ] || [ ! -s "$elig_dir/decision.json" ]; then
    printf '{\n  "schema": 1,\n  "decision": "hold",\n  "eligible": false,\n  "code": "missing-evidence",\n  "reason": "the eligibility decision could not run",\n  "proof": ""\n}\n' > "$elig_dir/decision.json"
  fi
  ( umask 077; cp "$elig_dir/decision.json" "$dir/.gtmworks-eligibility.json" 2> /dev/null ) || cp "$elig_dir/decision.json" "$dir/.gtmworks-eligibility.json" 2> /dev/null || true
  eligibility_decision=$(sed -n 's/^  "decision": "\([a-z]*\)",*$/\1/p' "$elig_dir/decision.json" | head -n 1)
  eligibility_code=$(sed -n 's/^  "code": "\([a-z-]*\)",*$/\1/p' "$elig_dir/decision.json" | head -n 1)
  eligibility_reason=$(sed -n 's/^  "reason": "\(.*\)",*$/\1/p' "$elig_dir/decision.json" | head -n 1)
  eligibility_proof_value=$(sed -n 's/^  "proof": "\([^"]*\)",*$/\1/p' "$elig_dir/decision.json" | head -n 1)
  eligibility_target_ref=$(sed -n 's/^  "targetRef": "\([^"]*\)",*$/\1/p' "$elig_dir/decision.json" | head -n 1)
  [ -n "$eligibility_target_ref" ] || eligibility_target_ref=$target_ref
  rm -rf "$elig_dir"; elig_dir=
  if [ "$eligibility_decision" = eligible ] && [ -n "$eligibility_proof_value" ]; then
    eligibility_decision=eligible
    return 0
  fi
  eligibility_decision=hold
  [ -n "$eligibility_code" ] || eligibility_code=missing-evidence
  [ -n "$eligibility_reason" ] || eligibility_reason='the eligibility decision held this update'
  return 1
}
# Revalidate a proof under the update lock just before anything is backed up or switched. The target image is exact
# ($1), $2 is yes when the moving main tag must still name it, $3 is the Plan board pin in the target install files.
eligibility_revalidate() {
  [ -n "${GTMWORKS_ELIGIBILITY_PROOF:-}" ] || return 0
  target_ref=$1
  tag_checked=${2:-yes}
  target_pin=$3
  proof_file=$dir/.gtmworks-eligibility.json
  if [ ! -s "$proof_file" ]; then
    eligibility_code=missing-evidence eligibility_reason='the eligibility proof is missing'
    return 1
  fi
  elig_dir=$(mktemp -d "$dir/.gtmworks-eligibility.XXXXXX" 2> /dev/null) || { elig_dir=; eligibility_code=missing-evidence eligibility_reason='the revalidation folder could not be made'; return 1; }
  elig_platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}' 2> /dev/null) || elig_platform=
  tag_digest_value=
  if [ "$tag_checked" = yes ]; then tag_digest_value=$(tag_digest "$image:main") || tag_digest_value=; fi
  target_image_id=
  if image_info "$target_ref"; then target_image_id=$ii_id; fi
  current_release_ref=$(cat "$dir/.install-release" 2> /dev/null || true)
  row=$(updates read 2> /dev/null) || row=
  IFS='|' read -r _ _ _ _ live_attempt live_generation _ <<ROW
$row
ROW
  case "$live_attempt" in ''|*[!0-9]*) live_attempt=null;; esac
  case "$live_generation" in ''|*[!0-9]*) live_generation=null;; esac
  running_json > "$elig_dir/running.json"
  {
    printf '{\n  "proof":'
    cat "$proof_file"
    printf ',\n  "live":{"proofId":"%s","platform":"%s","tagDigest":"%s","targetImageId":"%s","targetPin":"%s","currentRelease":"%s","attempt":%s,"generation":%s,"running":' \
      "$(json_escape "$GTMWORKS_ELIGIBILITY_PROOF")" "$(json_escape "$elig_platform")" "$(json_escape "$tag_digest_value")" "$(json_escape "$target_image_id")" "$(json_escape "$target_pin")" "$(json_escape "$current_release_ref")" "$live_attempt" "$live_generation"
    cat "$elig_dir/running.json"
    printf '}\n}\n'
  } > "$elig_dir/revalidate.json"
  status=0
  docker run --rm -i "$target_ref" node /app/scripts/update-decision.mjs revalidate < "$elig_dir/revalidate.json" > "$elig_dir/result.json" 2> /dev/null || status=$?
  ok=$(sed -n 's/^  "ok": \(true\|false\),*$/\1/p' "$elig_dir/result.json" | head -n 1)
  eligibility_code=$(sed -n 's/^  "code": "\([a-z-]*\)",*$/\1/p' "$elig_dir/result.json" | head -n 1)
  eligibility_reason=$(sed -n 's/^  "reason": "\(.*\)",*$/\1/p' "$elig_dir/result.json" | head -n 1)
  rm -rf "$elig_dir"; elig_dir=
  if [ "$status" -eq 0 ] && [ "$ok" = true ]; then return 0; fi
  [ -n "$eligibility_code" ] || eligibility_code=missing-evidence
  [ -n "$eligibility_reason" ] || eligibility_reason='the eligibility proof could not be revalidated'
  return 1
}

# #3504: the host Updater's private warm-up and atomic paired routing (spec #3498). Activation is held: beside the
# designated-main marker it needs a private host marker (`$XDG_STATE_HOME/gtmworks/warm-switch`, schema=1, install=,
# host=) that no command writes; only an isolated fixture writes it until #3505 and independent acceptance. The owner
# A keeps every stateful piece (APIs, streams, sockets, Engine sockets, the worker, gateway, Add-on and database); one
# page candidate B (GTMWORKS_WEB_ROLE=page) is warmed privately on the install network, probed as a real signed-in
# Member behind the Add-on gate, and given the page parts of new visits only after its routing validates and the
# journal records the switch. A failure before or after commit routes back to verified last-good by routing alone:
# backups are the install owner's (never restored over newer data), acknowledged writes stay, no client is drained by
# force and no candidate is retired by elapsed time alone.
warm_candidate_name=gtmworks-install-warm
warm_state_file=.gtmworks-pair
warm_dir_name=.gtmworks-warm
warm_marker() { printf '%s/gtmworks/warm-switch' "${XDG_STATE_HOME:-${HOME:-/nonexistent}/.local/state}"; }
# Whether this host may use the held warm-up path: the designated install and the private activation marker both name
# this canonical install folder and this machine. Unknown hosts, other installs and malformed markers are denied; no
# environment value, web setting or request header can activate it.
warm_activated() {
  designated=$(designation_marker)
  active=$(warm_marker)
  [ -f "$designated" ] && [ -f "$active" ] || return 1
  install_real=$(cd "$dir" && pwd -P 2> /dev/null || printf '%s' "$dir")
  machine_id=$(cat /etc/machine-id 2> /dev/null || cat /var/lib/dbus/machine-id 2> /dev/null || true)
  [ -n "$machine_id" ] || return 1
  for file in "$designated" "$active"; do
    [ "$(sed -n 's/^schema=//p' "$file" | head -n 1)" = 1 ] || return 1
    [ "$(sed -n 's/^install=//p' "$file" | head -n 1)" = "$install_real" ] || return 1
    [ "$(sed -n 's/^host=//p' "$file" | head -n 1)" = "$machine_id" ] || return 1
  done
  return 0
}
warm_digest() { printf 'sha256:%s\n' "$(sha256sum "$1" 2> /dev/null | cut -d' ' -f1)"; }
# Open client connections of one container: established TCP connections whose local port is the web server's 3000.
# Unreadable means held (never zero), so a candidate is never taken for retired when its sockets cannot be seen.
warm_connections() {
  out=$(docker exec "$1" node --input-type=module -e "import{readFileSync}from'node:fs';let n=0;for(const f of ['/proc/net/tcp','/proc/net/tcp6']){try{for(const l of readFileSync(f,'utf8').trim().split('\n').slice(1)){const p=l.trim().split(/\s+/);if(p[3]==='01'&&p[1].endsWith(':0BB8'))n++;}}catch{}}console.log(n)" 2> /dev/null) || out=
  case "$out" in ''|*[!0-9]*) printf 'unreadable\n';; *) printf '%s\n' "$out";; esac
}
warm_mem_mb() { case "${GTMWORKS_WARM_MEM_MB:-}" in ''|*[!0-9]*) awk '/^MemAvailable:/{printf "%d\n", $2/1024}' /proc/meminfo 2> /dev/null || true;; *) printf '%s\n' "$GTMWORKS_WARM_MEM_MB";; esac; }
warm_disk_mb() { case "${GTMWORKS_WARM_DISK_MB:-}" in ''|*[!0-9]*) df -Pk "$dir" 2> /dev/null | awk 'NR==2{printf "%d\n", $4/1024}' || true;; *) printf '%s\n' "$GTMWORKS_WARM_DISK_MB";; esac; }
warm_candidate_exists() { [ -n "$(docker ps -aq --filter "name=^/${warm_candidate_name}$" 2> /dev/null | head -n 1)" ]; }
warm_container_running() { [ "$(docker inspect --format '{{.State.Running}}' "$1" 2> /dev/null || true)" = true ]; }
warm_reset_state() {
  warm_s_phase= warm_s_attempt= warm_s_generation= warm_s_target_version=
  warm_s_owner_release= warm_s_owner_image_id= warm_s_owner_build=
  warm_s_candidate_release= warm_s_candidate_image_id= warm_s_candidate_build=
  warm_s_pair_digest= warm_s_last_good_digest= warm_s_backup= warm_s_retained=no
}
warm_load_state() {
  warm_reset_state
  [ -f "$dir/$warm_state_file" ] || return 1
  while IFS='=' read -r key value; do
    case "$key" in
      phase) warm_s_phase=$value;; attempt) warm_s_attempt=$value;; generation) warm_s_generation=$value;;
      target_version) warm_s_target_version=$value;;
      owner_release) warm_s_owner_release=$value;; owner_image_id) warm_s_owner_image_id=$value;; owner_build) warm_s_owner_build=$value;;
      candidate_release) warm_s_candidate_release=$value;; candidate_image_id) warm_s_candidate_image_id=$value;; candidate_build) warm_s_candidate_build=$value;;
      pair_digest) warm_s_pair_digest=$value;; last_good_digest) warm_s_last_good_digest=$value;;
      backup) warm_s_backup=$value;; retained) warm_s_retained=$value;;
    esac
  done < "$dir/$warm_state_file"
  return 0
}
warm_save_state() {
  warm_s_phase=$1
  ( umask 077; {
    printf 'schema=1\nphase=%s\nattempt=%s\ngeneration=%s\ntarget_version=%s\n' "$warm_s_phase" "$warm_s_attempt" "$warm_s_generation" "$warm_s_target_version"
    printf 'owner_release=%s\nowner_image_id=%s\nowner_build=%s\n' "$warm_s_owner_release" "$warm_s_owner_image_id" "$warm_s_owner_build"
    printf 'candidate_release=%s\ncandidate_image_id=%s\ncandidate_build=%s\n' "$warm_s_candidate_release" "$warm_s_candidate_image_id" "$warm_s_candidate_build"
    printf 'pair_digest=%s\nlast_good_digest=%s\nbackup=%s\nretained=%s\n' "$warm_s_pair_digest" "$warm_s_last_good_digest" "$warm_s_backup" "$warm_s_retained"
  } > "$dir/$warm_state_file.tmp" ) && mv -f "$dir/$warm_state_file.tmp" "$dir/$warm_state_file"
}
warm_clear_state() { rm -f "$dir/$warm_state_file" "$dir/$warm_state_file.tmp"; }
warm_headroom_gate() {
  mem=$(warm_mem_mb); disk=$(warm_disk_mb)
  min_mem=${GTMWORKS_WARM_MIN_MEM_MB:-512}; min_disk=${GTMWORKS_WARM_MIN_DISK_MB:-1024}
  case "$mem" in ''|*[!0-9]*) warm_reason='available memory cannot be read'; return 1;; esac
  case "$disk" in ''|*[!0-9]*) warm_reason='available disk cannot be read'; return 1;; esac
  if warm_candidate_exists; then
    warm_reason="a candidate container $warm_candidate_name still holds this install; only two app versions may overlap"
    return 1
  fi
  if [ "$mem" -lt "$min_mem" ]; then
    warm_reason="available memory ${mem} MB is below the ${min_mem} MB needed to warm a candidate"
    return 1
  fi
  if [ "$disk" -lt "$min_disk" ]; then
    warm_reason="available disk ${disk} MB is below the ${min_disk} MB needed for the candidate"
    return 1
  fi
  return 0
}
# Containers that must keep their identity while a candidate warms: worker, gateway and the Plan board Add-on.
warm_owner_fingerprint() {
  for svc in worker gateway plan-board; do
    cid=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$svc" 2> /dev/null | head -n 1) || cid=
    [ -z "$cid" ] || docker inspect --format '{{.Id}}|{{.State.StartedAt}}' "$cid" 2> /dev/null || true
  done
}
# Keep the last-good files and routes in the private journal folder; restoring them is the rollback of a commit that
# did not verify or an active pair that stopped matching.
warm_save_files() {
  for pair in "install.sh:previous-install.sh" "docker-compose.install.yml:previous-compose.yml" "gtmworks.sh:previous-gtmworks.sh" ".gtmworks-version:previous-version" ".install-release:previous-release"; do
    from=${pair%%:*}; to=${pair#*:}
    if [ -f "$dir/$from" ]; then cp "$dir/$from" "$dir/$warm_dir_name/$to" || return 1; else : > "$dir/$warm_dir_name/$to" || return 1; fi
  done
}
warm_restore_files() {
  [ -d "$dir/$warm_dir_name" ] || return 0
  for pair in "previous-install.sh:install.sh" "previous-compose.yml:docker-compose.install.yml" "previous-gtmworks.sh:gtmworks.sh" "previous-version:.gtmworks-version" "previous-release:.install-release"; do
    from=${pair%%:*}; to=${pair#*:}
    [ -f "$dir/$warm_dir_name/$from" ] || continue
    if [ -s "$dir/$warm_dir_name/$from" ]; then cp "$dir/$warm_dir_name/$from" "$dir/$to" || return 1; else rm -f "$dir/$to"; fi
  done
}
# Copy the target release's own files beside the journal so a commit interrupted after its route verified can finish,
# and a rollback before commit can put last-good files back.
warm_save_target_files() {
  for pair in "install.sh:target-install.sh" "docker-compose.install.yml:target-compose.yml" "gtmworks.sh:target-gtmworks.sh"; do
    from=${pair%%:*}; to=${pair#*:}
    [ -f "$stage/$from" ] && cp "$stage/$from" "$dir/$warm_dir_name/$to" || return 1
  done
}
warm_complete_target_files() {
  [ -s "$dir/$warm_dir_name/target-install.sh" ] && [ -s "$dir/$warm_dir_name/target-compose.yml" ] || return 0
  cp "$dir/$warm_dir_name/target-install.sh" "$dir/install.sh" || return 1
  cp "$dir/$warm_dir_name/target-compose.yml" "$dir/docker-compose.install.yml" || return 1
  [ ! -s "$dir/$warm_dir_name/target-gtmworks.sh" ] || cp "$dir/$warm_dir_name/target-gtmworks.sh" "$dir/gtmworks.sh" || return 1
  if main_ref "$warm_s_candidate_release" || [ "$warm_s_target_version" = main ]; then printf 'main\n' > "$dir/.gtmworks-version"; else printf '%s\n' "${warm_s_target_version:-$warm_s_owner_release}" > "$dir/.gtmworks-version"; fi
  printf '%s\n' "$warm_s_candidate_release" > "$dir/.install-release"
  rm -f "$dir/.gtmworks-pending"
  rm -rf "$dir/.gtmworks-pending.d"
}
# Restore verified last-good by routing (never by restoring a backup over newer data). A candidate with retained
# clients stays alive for them; with none it is removed and the journal is closed so a later update can make progress.
warm_rollback() {
  reason=${1:-failure}
  warm_load_state 2> /dev/null || true
  phase=${warm_s_phase:-}
  case "$phase" in committing|verifying|rolling-back|active)
    if [ -s "$dir/$warm_dir_name/last-good.conf" ]; then
      cp "$dir/$warm_dir_name/last-good.conf" "$dir/scripts/install-nginx.conf" || true
      compose exec -T gateway nginx -t > /dev/null 2>&1 || say "The last-good gateway configuration did not validate: run gtmworks status." >&2
      compose exec -T gateway nginx -s reload > /dev/null 2>&1 || say "The gateway did not reload the last-good route: run gtmworks status." >&2
    fi
    warm_restore_files || true
    ;;
  esac
  retained=$(warm_connections "$warm_candidate_name" 2> /dev/null || printf 'unreadable')
  if warm_candidate_exists && { [ "$retained" != 0 ] || [ "$warm_s_retained" = yes ]; }; then
    warm_s_retained=yes
    [ ! -f "$dir/$warm_state_file" ] || warm_save_state rolled-back
    say "The warm-up failed ($reason): verified last-good is serving again; the candidate is kept for ${retained} retained clients." >&2
  else
    if warm_candidate_exists; then docker rm -f "$warm_candidate_name" > /dev/null 2>&1 || true; fi
    warm_clear_state
    say "The warm-up failed ($reason): verified last-good is serving again; nothing was switched." >&2
  fi
}
# Crash and unfinished-update recovery for the pair journal, run under the update lock before the updater reads its
# row and again before any new warm-up. An uncommitted switch is undone by routing and files; a committed pair that no
# longer matches falls back to verified last-good; a rolled-back candidate leaves only once no client holds it.
warm_recover_route() {
  [ -f "$dir/$warm_state_file" ] || return 0
  warm_load_state
  case "$warm_s_phase" in
    preparing)
      if warm_candidate_exists; then docker rm -f "$warm_candidate_name" > /dev/null 2>&1 || true; fi
      warm_clear_state
      say 'The warm-up stopped before any route change: the last-good route stays serving and the candidate is removed.'
      ;;
    committing|verifying|rolling-back)
      if [ -s "$dir/$warm_dir_name/last-good.conf" ]; then
        cp "$dir/$warm_dir_name/last-good.conf" "$dir/scripts/install-nginx.conf" || return 1
        compose exec -T gateway nginx -t > /dev/null 2>&1 || return 1
        compose exec -T gateway nginx -s reload > /dev/null 2>&1 || return 1
      fi
      warm_restore_files || true
      retained=$(warm_connections "$warm_candidate_name" 2> /dev/null || printf 'unreadable')
      if warm_candidate_exists && [ "$retained" != 0 ]; then
        warm_s_retained=yes
        warm_save_state rolled-back
        say "The unfinished warm-up was routed back to verified last-good; the candidate is kept for ${retained} retained clients."
      else
        if warm_candidate_exists; then docker rm -f "$warm_candidate_name" > /dev/null 2>&1 || true; fi
        warm_clear_state
        say 'The unfinished warm-up was routed back to verified last-good; the candidate is removed.'
      fi
      ;;
    active)
      active_digest=$(warm_digest "$dir/scripts/install-nginx.conf")
      if [ "$active_digest" = "$warm_s_pair_digest" ] && warm_container_running "$warm_candidate_name"; then
        [ "$(cat "$dir/.install-release" 2> /dev/null || true)" = "$warm_s_candidate_release" ] || warm_complete_target_files || return 1
        return 0
      fi
      warm_rollback 'the committed pair no longer matched' || true
      ;;
    rolled-back)
      retained=$(warm_connections "$warm_candidate_name" 2> /dev/null || printf 'unreadable')
      if warm_candidate_exists && [ "$retained" != 0 ]; then
        warm_s_retained=yes
        warm_save_state rolled-back
      else
        if warm_candidate_exists; then docker rm -f "$warm_candidate_name" > /dev/null 2>&1 || true; fi
        warm_clear_state
        say 'No retained client holds the rolled-back candidate: it is retired and the last-good route stays.'
      fi
      ;;
    *) warm_clear_state;;
  esac
  return 0
}
# The candidate probed at an address until it passes, $2 more tries a second apart, as a signed-in Administrator who is there
# already: the new release's own pages switch opens their ten-minute session and deletes it (scripts/pages-switch.sh sw_signed,
# sw_unsign), so an update makes no person or Member (#4544). In a subshell, which keeps what that script names.
warm_probed() (
  . "$dir/$warm_dir_name/pages-switch.sh"
  wp_tries=$2 wp_status=1
  while :; do
    if sw_signed "$release_ref" && printf '%s' "$sp_cookie" | docker exec -i "$warm_candidate_name" node /app/scripts/update-warmup-probe.mjs "$1" "$warm_s_candidate_build" "$sp_slug" "${sp_board:-false}"; then wp_status=0; break; fi
    [ "$wp_tries" -gt 0 ] || break
    wp_tries=$((wp_tries - 1))
    sleep 1
  done >> "$dir/$warm_dir_name/probe.log" 2>&1
  sw_unsign
  exit "$wp_status"
)
# Private warm-up to a verified pair (#3504), called under the update lock from update_to after the backup and the
# eligibility revalidation. It rechecks headroom, starts the exact target digest as a page process with the owner's
# environment (no published port), probes it as a signed-in person behind the Add-on gate, fails over nothing, validates
# the candidate gateway file before replacing the served one, reloads once, verifies new visits through the gateway,
# and only then commits the target's files and the `active` journal. Any failure routes back and exits non-zero so
# the updater's failure pause keeps the release while the journal gives deterministic recovery.
warm_switch_to() {
  archive=${1:-}
  warm_recover_route || return 1
  if [ -f "$dir/$warm_state_file" ]; then
    warm_load_state
    say "The automatic update waits: a warm-up pair is still ${warm_s_phase:-recorded} in $dir. Nothing was switched: gtmworks $(recorded) keeps serving." >&2
    update_waits
  fi
  if ! warm_headroom_gate; then
    say "The automatic update waits: $warm_reason. Nothing was switched: gtmworks $(recorded) keeps serving." >&2
    update_waits
  fi
  warm_reset_state
  warm_s_attempt=$(sed -n 's/^  "attempt": \([0-9][0-9]*\),*$/\1/p' "$dir/.gtmworks-eligibility.json" 2> /dev/null | head -n 1)
  warm_s_generation=$(sed -n 's/^  "generation": \([0-9][0-9]*\),*$/\1/p' "$dir/.gtmworks-eligibility.json" 2> /dev/null | head -n 1)
  warm_s_target_version=$target
  warm_s_backup=$archive
  owner_cid=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=web 2> /dev/null | head -n 1) || owner_cid=
  if [ -z "$owner_cid" ]; then
    say "The automatic update waits: the running web owner is unknown. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
    update_waits
  fi
  warm_s_owner_release=$(cat "$dir/.install-release" 2> /dev/null || true)
  warm_s_owner_image_id=$(docker inspect --format '{{.Image}}' "$owner_cid" 2> /dev/null || true)
  warm_s_owner_build=$(docker exec "$owner_cid" node --input-type=module -e "import{readFileSync}from'node:fs';console.log(JSON.parse(readFileSync('/app/.next/required-server-files.json','utf8')).config.deploymentId)" 2> /dev/null | tr -d '\r\n' || true)
  target_identity=$(docker run --rm "$release_ref" node /app/scripts/update-warmup.mjs identity 2> /dev/null || true)
  warm_s_candidate_build=$(printf '%s' "$target_identity" | sed -n 's/.*"identity": *"\([A-Za-z0-9_-]\{4,128\}\)".*/\1/p' | head -n 1)
  warm_s_candidate_image_id=$(docker image inspect --format '{{.Id}}' "$release_ref" 2> /dev/null || true)
  warm_s_candidate_release=$release_ref
  case "$warm_s_owner_build" in ''|*[!A-Za-z0-9_-]*) warm_reason='the running web build identity cannot be read';; esac
  if [ -z "${warm_s_owner_build:-}" ] || ! printf '%s' "$warm_s_owner_build" | grep -Eq '^[A-Za-z0-9_-]{4,128}$'; then
    say "The automatic update waits: the running web build identity cannot be read. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
    update_waits
  fi
  if ! printf '%s' "$warm_s_candidate_build" | grep -Eq '^[A-Za-z0-9_-]{4,128}$' || [ -z "$warm_s_candidate_image_id" ]; then
    say "The automatic update waits: the target build identity or exact digest cannot be read. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
    update_waits
  fi
  if [ "$warm_s_owner_build" = "$warm_s_candidate_build" ] || [ "$warm_s_owner_image_id" = "$warm_s_candidate_image_id" ]; then
    say "The automatic update waits: the target is not a distinct candidate pair from the running pair. Nothing was switched: gtmworks ${previous:-(the previous release)} keeps serving." >&2
    update_waits
  fi
  ( umask 077; mkdir -p "$dir/$warm_dir_name" ) || { say "The automatic update waits: the private warm-up folder cannot be made. Nothing was switched." >&2; update_waits; }
  if ! docker run --rm "$release_ref" cat /app/install/scripts/pages-switch.sh > "$dir/$warm_dir_name/pages-switch.sh" 2> /dev/null || [ ! -s "$dir/$warm_dir_name/pages-switch.sh" ]; then
    say "The automatic update waits: the target's own check cannot be read. Nothing was switched." >&2
    update_waits
  fi
  : > "$dir/$warm_dir_name/probe.log"
  cp "$dir/scripts/install-nginx.conf" "$dir/$warm_dir_name/last-good.conf" || return 1
  warm_save_files || return 1
  ( umask 077; docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$owner_cid" 2> /dev/null | grep -v '^GTMWORKS_WEB_ROLE=' > "$dir/$warm_dir_name/candidate.env"; printf 'GTMWORKS_WEB_ROLE=page\n' >> "$dir/$warm_dir_name/candidate.env" )
  grep -q '^GTMWORKS_WEB_ROLE=page$' "$dir/$warm_dir_name/candidate.env" || { say "The automatic update waits: the candidate environment cannot be prepared. Nothing was switched." >&2; update_waits; }
  warm_network=$(docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}\n{{end}}' "$owner_cid" 2> /dev/null | sed '/^$/d' | head -n 1 || true)
  [ -n "$warm_network" ] || warm_network=gtmworks-install_default
  all_networks=$(docker inspect --format '{{range $k,$v := .NetworkSettings.Networks}}{{$k}}\n{{end}}' "$owner_cid" 2> /dev/null | sed '/^$/d' || true)
  warm_before=$(warm_owner_fingerprint)
  warm_save_state preparing
  if ! docker run -d --name "$warm_candidate_name" --label "gtmworks.warm=$dir" --network "$warm_network" --env-file "$dir/$warm_dir_name/candidate.env" "$release_ref" sh -c 'node lib/install-env.mjs validate web && exec node scripts/web-server.mjs' > /dev/null 2> "$dir/$warm_dir_name/start.log"; then
    warm_rollback 'the candidate container did not start'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  for net in $all_networks; do
    [ "$net" = "$warm_network" ] || docker network connect "$net" "$warm_candidate_name" > /dev/null 2>&1 || true
  done
  ports=$(docker inspect --format '{{json .HostConfig.PortBindings}}' "$warm_candidate_name" 2> /dev/null | tr -d '\r\n' || true)
  case "$ports" in ''|null|'{}') ;; *) warm_rollback "the candidate exposed a public port ($ports)"; { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; };; esac
  probe_seconds=${GTMWORKS_WARM_PROBE_WAIT:-30}
  case "$probe_seconds" in ''|*[!0-9]*) probe_seconds=30;; esac
  if ! warm_probed http://127.0.0.1:3000 "$probe_seconds"; then
    warm_rollback 'the candidate did not answer the private authenticated app and board probes'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  warm_after=$(warm_owner_fingerprint)
  if [ "$warm_before" != "$warm_after" ]; then
    warm_rollback 'warming the candidate changed the gateway, worker or Add-on owner'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  warm_retained=$(warm_connections "$warm_candidate_name")
  if [ "$warm_retained" != 0 ]; then
    warm_rollback "the candidate already had ${warm_retained} client connections while private"
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  gateway_image=$(sed -n '/^  gateway:$/,/^  [^ ]/s/^    image: //p' "$dir/docker-compose.install.yml" 2> /dev/null | head -n 1 || true)
  [ -n "$gateway_image" ] || gateway_image="${GTMWORKS_WARM_GATEWAY_IMAGE:-nginx:1.30.9-alpine}"
  gateway_cid=$(docker ps -q --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=gateway 2> /dev/null | head -n 1) || gateway_cid=
  : > "$dir/$warm_dir_name/real-ip.conf"
  if [ -n "$gateway_cid" ]; then docker cp "$gateway_cid:/etc/nginx/gtmworks-real-ip.conf" "$dir/$warm_dir_name/real-ip.conf" > /dev/null 2>&1 || : > "$dir/$warm_dir_name/real-ip.conf"; fi
  ( umask 077; printf '{"page":"%s","owner":"web","builds":{"%s":"web","%s":"%s"}}\n' "$warm_candidate_name" "$warm_s_owner_build" "$warm_s_candidate_build" "$warm_candidate_name" > "$dir/$warm_dir_name/route-input.json" )
  if ! docker run --rm -i --entrypoint node -v "$dir/$warm_dir_name/last-good.conf:/base.conf:ro" "$release_ref" /app/scripts/update-warmup.mjs route /base.conf < "$dir/$warm_dir_name/route-input.json" > "$dir/$warm_dir_name/pair.conf" 2> "$dir/$warm_dir_name/route.log"; then
    warm_rollback 'the candidate routing configuration could not be generated'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  if ! docker run --rm --entrypoint node -v "$dir/$warm_dir_name/last-good.conf:/base.conf:ro" -v "$dir/$warm_dir_name/pair.conf:/pair.conf:ro" "$release_ref" /app/scripts/update-warmup.mjs validate /base.conf /pair.conf < "$dir/$warm_dir_name/route-input.json" > "$dir/$warm_dir_name/validate.json" 2> /dev/null || ! sed -n 's/.*"ok": *true.*/yes/p' "$dir/$warm_dir_name/validate.json" | grep -q yes; then
    warm_rollback 'the candidate routing configuration did not validate against the last-good routes'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  if ! docker run --rm --network "$warm_network" --entrypoint nginx -v "$dir/$warm_dir_name/pair.conf:/etc/nginx/conf.d/default.conf:ro" -v "$dir/$warm_dir_name/real-ip.conf:/etc/nginx/gtmworks-real-ip.conf:ro" "$gateway_image" nginx -t > "$dir/$warm_dir_name/nginx-test.log" 2>&1; then
    warm_rollback 'the candidate routing configuration failed nginx validation'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  warm_save_target_files || return 1
  warm_s_last_good_digest=$(warm_digest "$dir/$warm_dir_name/last-good.conf")
  warm_s_pair_digest=$(warm_digest "$dir/$warm_dir_name/pair.conf")
  warm_save_state committing
  cp "$dir/$warm_dir_name/pair.conf" "$dir/scripts/install-nginx.conf" || { warm_rollback 'the candidate route could not be placed'; { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }; }
  if ! compose exec -T gateway nginx -t > "$dir/$warm_dir_name/gateway-test.log" 2>&1; then
    warm_rollback 'the gateway refused the candidate route before reload'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  if ! compose exec -T gateway nginx -s reload > "$dir/$warm_dir_name/gateway-reload.log" 2>&1; then
    warm_rollback 'the gateway did not reload the candidate route'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  warm_save_state verifying
  verify_seconds=${GTMWORKS_WARM_VERIFY_WAIT:-10}
  case "$verify_seconds" in ''|*[!0-9]*) verify_seconds=10;; esac
  if ! warm_probed http://gateway:8080 "$verify_seconds"; then
    warm_rollback 'the routed pair did not verify through the gateway'
    { [ -z "$archive" ] || say "Backup: $archive" >&2; exit 1; }
  fi
  warm_save_state active
  warm_complete_target_files || return 1
  say "The warm-up verified: page parts of new visits go to gtmworks $target ($release_ref); the owner keeps the APIs, streams and state."
  say "gtmworks $target is running: $release_ref"
  [ -z "$archive" ] || say "Backup: $archive"
  return 0
}

# The pages' switch while people and Agents work (#4495, ADR 0088): the app, the worker and the Plan board move to a newer
# main build beside the ones that serve, at any time. This file decides whether, says why not, and records it; the switch
# itself is scripts/pages-switch.sh, taken out of the new release's image into .gtmworks-switch/, so the version that began
# one also finishes or undoes it.
#
# It is off until `gtmworks pages-switch on` is run on the host. That writes a private marker that names this install's folder
# and this machine, outside the install, so a copy of the folder on another machine has it off. No web setting, request or
# environment value turns it on.
switch_dir=.gtmworks-switch
switch_state=$switch_dir/state
switch_script=$switch_dir/pages-switch.sh
# The build the pages did not move to: its digest, until when it is not tried again, and the code of why.
switch_held_file=.gtmworks-switch-held
# A build that is the quiet hour's is never tried so again: until a moment that does not come.
switch_never=9999999999
# The migrations a switch that went back left applied, after the release they were left to (refuse_older).
ahead_file=.gtmworks-ahead
switch_marker() { printf '%s/gtmworks/pages-switch' "${XDG_STATE_HOME:-${HOME:-/nonexistent}/.local/state}"; }
switch_identity() {
  sw_machine=$(cat /etc/machine-id 2> /dev/null || cat /var/lib/dbus/machine-id 2> /dev/null || true)
  [ -n "$sw_machine" ] || return 1
  printf 'schema=1\ninstall=%s\nhost=%s\n' "$(cd "$dir" && pwd -P)" "$sw_machine"
}
switch_on() { [ -f "$(switch_marker)" ] && sw_mine=$(switch_identity) && [ "$(cat "$(switch_marker)")" = "$sw_mine" ]; }
switch_now() { sed -n "s/^$1=//p" "$dir/$switch_state" 2> /dev/null | tail -n 1; }
# Why the pages of a build did not move, as a code the database and the updates window know (pages_waiting), from the status
# its installer answered with (install.sh leaves_agents, apply_migrations).
pages_code() { case "$1" in 81) echo cutover;; 82) echo engine;; 83) echo services;; 84) echo plugin;; 85) echo slow;; *) echo unread;; esac; }
pages_why() {
  case "$1" in
    cutover) echo 'the release changes the database in a way the version before cannot run on';;
    engine) echo 'the release pins another Engine';;
    services) echo 'the release changes a service around the app';;
    plugin) echo "the release's pages are not proven with the version the Agents run";;
    slow) echo 'the release changes the database for longer than people may wait';;
    unproven) echo 'the build could not be proved to be the one the checks passed';;
    memory) echo 'this machine has too little free memory to run two versions beside each other';;
    disk) echo 'this machine has too little free disk space to run two versions beside each other';;
    open) echo 'pages opened before the last update are still open in a browser, and only two versions run at once: it goes on once they are closed or loaded again';;
    busy) echo 'a long write kept the running version from handing over';;
    failed) echo 'the newest version did not pass its checks or stopped answering, so the version before serves; a newer version is tried after an hour';;
    *) echo 'what the release changes could not be read';;
  esac
}
pages_waiting() { updates pages-waiting "$1" > /dev/null 2>&1 || true; }
switch_failed_build() { switch_held_for failed $(( $(date +%s) + 86400 )); }
switch_held_for() { printf '%s %s %s\n' "${release_ref##*@}" "$2" "$1" > "$dir/$switch_held_file"; }
# The code the newest build is held by now, or nothing.
switch_held() {
  read -r sh_digest sh_until sh_code 2> /dev/null < "$dir/$switch_held_file" || return 0
  [ "$sh_digest" = "${probed:-$sh_digest}" ] && [ "$(date +%s)" -lt "$sh_until" ] || return 0
  # No wait is longer than a day but the one that waits for the quiet hour: the clock was ahead when it was written.
  [ "$sh_until" = "$switch_never" ] || [ "$sh_until" -le $(( $(date +%s) + 86400 )) ] || return 0
  printf '%s\n' "$sh_code"
}
# When the updater first saw that the channel names this build, in seconds: at most a minute after it was published.
switch_seen() {
  [ -n "$probed" ] || return 0
  read -r se_digest se_at 2> /dev/null < "$dir/.gtmworks-switch-seen" || se_digest=
  if [ "$se_digest" != "$probed" ]; then se_at=$(date +%s); printf '%s %s\n' "$probed" "$se_at" > "$dir/.gtmworks-switch-seen"; fi
  printf '%s\n' "$se_at"
}
# Whether this machine has room for two versions beside each other. What cannot be read is no room.
switch_room() {
  sr_mem=$(warm_mem_mb) sr_disk=$(warm_disk_mb)
  case "$sr_mem" in ''|*[!0-9]*) return 1;; esac
  [ "$sr_mem" -ge "${GTMWORKS_SWITCH_MIN_MEM_MB:-1536}" ] || { switch_code=memory; return 1; }
  case "$sr_disk" in ''|*[!0-9]*) return 1;; esac
  [ "$sr_disk" -ge "${GTMWORKS_SWITCH_MIN_DISK_MB:-4096}" ] || { switch_code=disk; return 1; }
}
# Whether the pages can move to the newest build now, whoever works; switch_code says what holds them, and is empty where
# this install does not switch at all.
switch_due() {
  switch_code=
  if ! switch_on || [ "$(recorded)" != main ]; then return 1; fi
  switch_seen > /dev/null
  [ -z "$repair" ] || { switch_code=unread; pages_waiting unread; return 1; }
  switch_code=$(switch_held)
  if [ -z "$switch_code" ]; then
    switch_code=unread
    if [ -f "$dir/$switch_state" ]; then switch_code=open
    elif agents_on_their_own && switch_room; then switch_code=; fi
  fi
  pages_waiting "$switch_code"
  [ -z "$switch_code" ]
}
# The build is the one the successful run of main's checks published, and so is the Plan board it pins (#3503,
# lib/update-eligibility.mjs), asked of GitHub and the registry. Test releases have neither. An answer of no is asked again
# after ten minutes, as GitHub answers a machine without a token 60 times an hour.
pages_published() {
  [ -z "$releases" ] || return 0
  waiting="$(pages_why unproven)"
  pp_platform=$(docker version --format '{{.Server.Os}}/{{.Server.Arch}}' 2> /dev/null) || pp_platform=
  pp_image=$(docker image inspect --format '{{.Id}}' "$release_ref" 2> /dev/null) || pp_image=
  pp_answer=$(printf '{"platform":"%s","remote":{"repository":"%s","api":"https://api.github.com","raw":"https://raw.githubusercontent.com","registry":"https://ghcr.io","image":"%s"},"digest":"%s","imageId":"%s","pin":"%s"}' \
    "$pp_platform" "$repository" "$image" "${release_ref##*@}" "$pp_image" "$(pin_in_compose "$stage/docker-compose.install.yml" plan-board)" \
    | docker run --rm -i "$release_ref" node /app/scripts/update-decision.mjs published 2> /dev/null) && return 0
  waiting="$waiting$(printf '%s' "$pp_answer" | sed -n 's/^  "reason": "\(.*\)",*$/ (\1)/p' | head -n 1)"
  switch_held_for unproven $(( $(date +%s) + 600 ))
  return 1
}
switch_run() { sh "$dir/$switch_script" "$@"; }
# The new release's own script, then the files of the one that runs, kept before anything of the new one is placed.
switch_begin() {
  ( umask 077; mkdir -p "$switch_dir" ) && docker run --rm "$release_ref" cat /app/install/scripts/pages-switch.sh > "$switch_script" 2> /dev/null && [ -s "$switch_script" ] \
    && switch_run begin "$release_ref" "${GTMWORKS_SWITCH_SEEN:-}" && return 0
  # Nothing began: the next look is in ten minutes.
  switch_held_for unread $(( $(date +%s) + 600 ))
  return 1
}
# What a switch that went back left the database with, for the release that serves again.
switch_leaves_ahead() {
  { cat .install-release; database_migrations; } > "$ahead_file.tmp" && mv "$ahead_file.tmp" "$ahead_file" || rm -f "$ahead_file.tmp"
  # The copy taken before it is no way back from here: what was written since is in the database that serves.
  rm -f "$way_back_file"
}
# The installer stopped before the switch was whole: the version before serves, on its own files, and the database keeps what
# was written. It ends this update.
switch_failed() {
  if ! switch_run undo; then
    say "Putting the version before back did not finish: the updater does it on its next run, or run gtmworks install." >&2
    say_copies >&2
    exit 1
  fi
  switch_leaves_ahead
  say "gtmworks ${previous:-(the previous release)} keeps serving, on its own files again." >&2
  case "$1" in
    75) rm -f -- "$copy"; exit 75;;
    86) switch_held_for busy $(( $(date +%s) + 300 )); waiting=$(pages_why busy); automatic_waits;;
    # The installer's last asking about the Agents found another answer than the first (install.sh agents_still_left).
    76) switch_held_for unread $(( $(date +%s) + 300 )); waiting='something of the Agents changed while the switch was prepared'; automatic_waits;;
    85) switch_held_for slow "$switch_never"; waiting=$(pages_why slow); automatic_waits;;
  esac
  switch_failed_build
  say "The switch of the pages to $target failed (exit $1): the new version was never served, or gave its place back." >&2
  say_copies >&2
  exit 1
}
# The new version is whole. It is watched for half a minute, and gives its place back when it stops answering.
switch_done() {
  switch_run commit "$(date -d "$(docker image inspect --format '{{.Created}}' "$release_ref" 2> /dev/null)" +%s 2> /dev/null || true)"
  rm -f "$switch_held_file"
  tail -n 1 .gtmworks-switches | switch_said
  say 'While the version before is kept beside it, it serves again with: gtmworks pages-switch back'
  switch_watched=0
  switch_run watch "${GTMWORKS_SWITCH_WATCH:-30}" || switch_watched=$?
  [ "$switch_watched" -ne 0 ] || return 0
  switch_failed "$switch_watched"
}
# A line of .gtmworks-switches in words: how long after its publication a build was live.
switch_said() {
  read -r sd_release sd_built sd_seen _ sd_live || return 0
  sd_built=${sd_built#built=} sd_seen=${sd_seen#seen=} sd_live=${sd_live#live=}
  case "$sd_live" in ''|*[!0-9]*) return 0;; esac
  sd_words="The pages moved to ${sd_release##*/} at $(moment "$sd_live")"
  case "$sd_seen" in ''|*[!0-9]*) ;; *) sd_words="$sd_words, $((sd_live - sd_seen)) seconds after this machine saw it published";; esac
  case "$sd_built" in ''|*[!0-9]*) ;; *) sd_words="$sd_words and $((sd_live - sd_built)) seconds after it was built";; esac
  say "$sd_words."
}
# While the version before may still take back by itself (scripts/pages-switch.sh sw_can_go_back), no Company's Agents move to
# the new one: a page of the version before is not proven with them.
switch_may_go_back() {
  [ -f "$dir/$switch_state" ] || return 1
  [ "$(switch_now phase)" = kept ] || return 0
  # Below nothing it was written while the clock was ahead (moment_in), and is long ago.
  sm_age=$(( $(date +%s) - $(switch_now live) ))
  [ "$sm_age" -ge 0 ] && [ "$sm_age" -lt "${GTMWORKS_SWITCH_KEEP:-600}" ]
}
# The updater's look at a switch each minute. 3: the version before serves again, after a switch that was cut off or a fault;
# another failure is tried again on the next run.
switch_tick() {
  [ -f "$dir/$switch_state" ] || return 0
  # Read first: an undoing that leaves nothing behind takes the state with it.
  st_build=$(switch_now new_release) st_status=0
  switch_run tick || st_status=$?
  # Another install step holds the lock: the next run looks again.
  [ "$st_status" -ne 75 ] || return 0
  if [ "$st_status" -eq 3 ]; then
    switch_leaves_ahead
    release_ref=$st_build
    switch_failed_build
  fi
  # Cut off between the installer's end and this command's own record of it.
  if [ "$(switch_now phase)" = kept ] && [ -n "$(pending)" ]; then record_target main; fi
  return "$st_status"
}
# Before anything else changes the install, a switch is over: one that was cut off is undone, and the version kept beside goes.
switch_settle() {
  [ -f "$switch_state" ] || return 0
  switch_tick || true
  [ ! -f "$switch_state" ] || switch_run settle || fail 'The version kept beside the one that runs could not be removed. Nothing was changed.'
}
op_pages_switch() {
  check_prerequisites
  in_install
  check_project_owner
  if [ "$setting" = on ]; then
    [ "$(recorded)" = main ] || fail 'Only an install that follows the main channel moves its pages while people and Agents work. Nothing was changed.'
    sw_mine=$(switch_identity) || fail 'This machine has no identity of its own (/etc/machine-id), so the switch cannot be tied to it. Nothing was changed.'
    ( umask 077; mkdir -p "$(dirname "$(switch_marker)")" && printf '%s\n' "$sw_mine" > "$(switch_marker)" ) || fail 'It could not be turned on.'
    say 'On: with automatic updates on, the pages of each newer main build go live while people and Agents work. Turn it off with: gtmworks pages-switch off'
    return
  fi
  if [ "$setting" = off ]; then
    rm -f "$(switch_marker)" || fail 'It could not be turned off.'
    pages_waiting ''
    say 'Off: updates wait for a quiet hour again. A version kept beside the one that runs goes once nobody is connected to it.'
    return
  fi
  lock_update
  [ "$(switch_now phase)" = kept ] || fail 'No version before is kept beside the one that runs. To go back with a full update, see docs/install.md. Nothing was changed.'
  release_ref=$(switch_now new_release)
  switch_run back || fail 'It did not go back.'
  switch_leaves_ahead
  switch_failed_build
  say "gtmworks $(running_version) serves again, with everything written since. The version you went back from is not installed again."
}

# A line of the updater that also goes in the update's own log, where a person looks for what the update did.
tell() { say "$1"; say "$1" >> "$log"; }
# The new version did not come up: the backup the update took ($archive) goes back with $back, the version from before. A
# backup an earlier try took (#4451) is older than what people and Agents wrote meanwhile, and a restore replaces that, so
# it is saved first, in a folder a person removes. When it cannot be saved, nothing is put back.
put_back() {
  written=
  if grep -q '^Using the backup an earlier try took' "$log"; then
    taken=$(moment "$kept_since")
    written=$dir/backups/written-since-backup-$(date -u +%Y%m%dT%H%M%SZ)
    ran=$(docker ps -q --filter 'name=^gtmworks-') || ran=
    if ! save_written "$written" >> "$log" 2>&1; then
      tell "The new version did not come up healthy, and what was written since the backup taken at $taken could not be saved (see $log), so that backup was not put back: the data stays as it is. To finish the update, run gtmworks install. To go back to gtmworks $back instead, and lose what people and Agents wrote since $taken: gtmworks restore $(quote "$archive") --version $back --no-backup" >&2
      return 1
    fi
  fi
  data_before=$(data_created) || data_before=
  # An update that copied only the database touched no Company's Agents, so none is touched on the way back (#4492).
  agents_stay=
  ! is_database_copy "$archive" || agents_stay=yes
  if GTMWORKS_PUT_BACK=yes GTMWORKS_AGENTS_FOLLOW=$agents_stay sh "$dir/gtmworks.sh" --command --dir "$dir" restore "$archive" --version "$back" --yes --no-backup >> "$log" 2>&1; then
    if [ -z "$written" ]; then say "The new version did not come up healthy: gtmworks $back is back, with the data from before the update."
    else tell "The new version did not come up healthy: gtmworks $back is back, with the data of the backup taken at $taken. What people and Agents wrote since then is not in it: it is saved in $written, the database as it was right before the update in database.dump and the files in files.tgz. What went into the database while the update ran is in neither. Remove that folder once nobody needs it."; fi
    return 0
  fi
  if names_store_backup "$archive"; then
    # What the store did not give is asked for again by the same command, which goes on from there. With nothing replaced yet
    # people may go on writing, so the command then asks, and saves what is there first.
    if [ -s "$dir/$restoring_file" ]; then half='gtmworks does not serve until it does, and the updater tries again within the hour. ' ask_nothing=' --yes --no-backup'; else half='' ask_nothing=''; fi
    tell "The new version did not come up healthy, and putting gtmworks $back back from the store did not finish. ${half}To run it yourself: gtmworks restore $(quote "$archive") --version $back$ask_nothing" >&2
  else say "The new version did not come up healthy, and putting gtmworks $back back did not finish: run gtmworks install." >&2; fi
  if [ -n "$written" ]; then
    tell "What people and Agents wrote since the backup taken at $taken is saved in $written." >&2
    # Saving it stopped everything. A restore that stopped before it replaced anything leaves it so: what ran starts
    # again, and the failure is recorded in the database. One from the store keeps the volume, so its own record tells.
    if [ -n "$data_before" ] && [ "$(data_created)" = "$data_before" ] && { [ ! -s "$dir/$restoring_file" ] || ! names_store_backup "$archive"; }; then
      start_again "$ran" >> "$log" 2>&1
      tries=30
      until updates read > /dev/null 2>&1 || [ "$tries" -eq 0 ]; do tries=$((tries-1)); sleep 1; done
    fi
  fi
  return 1
}
# What a save of the written files stopped (save-since), started again when nothing was replaced: the services, and the
# containers $1 that ran beside them.
start_again() {
  compose start || true
  for one in $1; do docker start "$one" || true; done
}
# What was written since the kept backup, into the new folder $1: the database as the update saved it, then the files,
# which stops everything until the restore.
save_written() {
  [ -s "$dir/backups/$update_dump" ] || { say "The database saved before the update is not in $dir/backups."; return 1; }
  ( umask 077; mkdir "$1" ) && mv "$dir/backups/$update_dump" "$1/database.dump" || return 1
  run_installer save-since "$kept_since" "$1/files.tgz" && return 0
  # The data stays, so the copy of the database is again only the update's own.
  mv "$1/database.dump" "$dir/backups/$update_dump" && rmdir "$1"
  return 1
}
op_updater() {
  in_install
  mkdir -p "${update_lock%/*}" 2> /dev/null || return 0
  # One updater at a time; cron starts one every minute whether the last one finished or not.
  exec 7>"${update_lock%/*}/updater.lock"
  flock -n 7 || return 0
  # After the server starts again, each Company's work disk is mounted and its Engine and sandbox started (#507, ADR
  # 0032): they cannot start before. The installer does nothing for a Company that runs, and nothing while another
  # install step holds its lock; what it did is in the log beside the updater's.
  run_installer disks > "$dir/.gtmworks-disks.log" 2>&1 || true
  if restore_again; then return 0; fi
  # An Add-on an Administrator asked for is installed before anything else, gtmworks's own update included.
  addon_requests
  # An install whose two files were put back by hand to a release without an Add-on, its installer then run (#1672), still
  # runs that Add-on's container: removed here. Not while a person's update holds the update lock, mid-swap of the files,
  # and only from the folder that owns the install Docker runs, as an install, update or restore checks first.
  ( flock -n 9 || exit 0; ( check_project_owner ) > /dev/null 2>&1 || exit 0; drop_gone_addons ) 9>> "$update_lock"
  # A pull of a moving tag was recorded (#3064, pull_moving): the downloads a newer one replaced go, under the install
  # lock and never during a person's update or go-back, which hold the update lock, and only from the folder that owns
  # the install Docker runs, as drop_gone_addons above. Until it runs whole it runs again.
  if [ -f "$dir/.gtmworks-pulled-new" ]; then
    ( flock -n 9 || exit 0; ( check_project_owner ) > /dev/null 2>&1 || exit 0
      run_installer images > "$dir/.gtmworks-images.log" 2>&1 || true ) 9>> "$update_lock"
  fi
  # A restore whose generation could not be written onto its row is finished here, under the update lock a restore takes,
  # without replacing the data again (#3168).
  ( flock -n 9 || exit 0; publish_generation_pending ) 9>> "$update_lock"
  # An unfinished private warm-up or a committed pair that no longer matches is recovered under the update lock before
  # the updater reads its row (#3504): a crash either side of the switch never leaves a partial route or uncertain state.
  ( flock -n 9 || exit 0; warm_recover_route ) 9>> "$update_lock"
  # A switch of the pages (#4495): one that was cut off is undone, a new version at fault gives its place back, and the
  # version kept beside goes once nobody is connected to it.
  switched=0
  ( flock -n 9 || exit 0; switch_tick ) 9>> "$update_lock" || switched=$?
  # No database, or one from before #443: nothing to read, nothing to do.
  row=$(updates read 2> /dev/null) || return 0
  # What is left is told in steps of 100 MB, so a disk that is short does not write the row every minute.
  short=$(disk_short) short=${short%% *}
  updates ran "${short:+$((short / 100 * 100))}" > /dev/null 2>&1 || true
  # #2119's wait file, replaced by the quiet hour's (#2889).
  rm -f "$dir/.gtmworks-auto-wait"
  IFS='|' read -r button auto state used attempt generation _ <<ROW
$row
ROW
  case "$used" in *[!0-9]*) used=;; esac
  case "$attempt" in *[!0-9]*) attempt=;; esac
  case "$generation" in *[!0-9]*) generation=;; esac
  due_file=$dir/.gtmworks-auto-due
  busy_file=$dir/.gtmworks-busy-at
  checked_file=$dir/.gtmworks-auto-checked
  failed_file=$dir/.gtmworks-auto-failed
  # This updater holds its lock, so an update still marked running belongs to one the machine stopped. It failed, so it
  # holds the automatic update for an hour from now, as any failed update does (ADR 0058).
  # Where it stopped is the last stage it reported, and whether the previous version serves again cannot be told (#3098).
  # One stopped before anything was switched kept the version it ran. An install left on another release's files than the
  # one it runs waits to be finished, which the window then says, with Update now to do it (#3411).
  if [ "$state" = updating ]; then
    if unfinished; then
      stopped_in=$(reported_stage)
      updates failed "$(running_version)" "${stopped_in:-install}" unconfirmed unfinished "$attempt" > /dev/null 2>&1 \
        || updates failed "$(running_version)" "${stopped_in:-install}" unconfirmed interrupted "$attempt" > /dev/null
    else
      stopped_in=$(reported_stage)
      case "$stopped_in" in ''|download|backup) recovery=kept;; *) recovery=unconfirmed;; esac
      # A switch of the pages that was cut off is undone by now, so what serves is known (#4495).
      [ "$switched" -ne 3 ] || recovery=restored
      updates failed "$(running_version)" "$stopped_in" "$recovery" interrupted "$attempt" > /dev/null
    fi
    date +%s > "$failed_file"
    return 0
  fi
  if [ "$switched" -ne 0 ]; then
    date +%s > "$failed_file"
    updates failed "$(running_version)" install "$( [ "$switched" -eq 3 ] && echo restored || echo unconfirmed)" interrupted "$attempt" > /dev/null 2>&1 || true
    return 0
  fi
  if [ "$state" = requested ] && [ "$button" != t ]; then
    updates ignore > /dev/null
    say 'An update was asked for while the Update now button is off (gtmworks update-button off): ignored.'
    return 0
  fi
  # The nightly backup goes before an automatic update; a person who pressed Update now does not wait for it. What was
  # read above is as old as the backup was long, so an update is looked at on the next run.
  # An update that did not finish is finished first: no backup runs with its files, and the backup stays due.
  if [ "$state" != requested ] && ! unfinished && nightly_due && nightly_backup; then return 0; fi
  # Until a quiet hour comes, or while finishing it fails, a night without a backup is said.
  if [ "$state" != requested ] && unfinished && nightly_due && [ "$nightly_since" -ge 10800 ]; then nightly_held; fi
  # The Companies whose Agents wait for the release that runs (#4492) are looked at before a newer one, under the update
  # lock. Update now is a person's own choice, so it does not wait for them.
  if [ "$state" != requested ] && ! unfinished && ! switch_may_go_back; then
    followed=0
    ( flock -n 9 || exit 1; ( check_project_owner ) > /dev/null 2>&1 || exit 1; follow_agents ) 9>> "$update_lock" || followed=$?
    [ "$followed" -ne 0 ] || return 0
  fi
  if [ "$state" = requested ]; then why=request
  # An update that did not finish is finished whether automatic updates are on or off: someone asked for it, and until it is
  # there is no nightly backup. With them off it brings nothing newer, as only the release it began is installed.
  elif [ "$auto" = t ] || unfinished; then why=auto
  else rm -f "$due_file" "$busy_file"; return 0; fi
  # An update that did not finish (#3411): gtmworks update refuses it until gtmworks install finishes it, so the updater
  # runs that instead, under the same rules: an automatic one in a quiet hour, Update now at once. One passing Docker
  # fault then never turns automatic updates off until a person runs a command on the server.
  repair=
  updater_step=update
  if unfinished; then repair=yes updater_step=install; fi
  # A person's own update or install holds the update lock: the request waits for the next run.
  flock -n "$update_lock" true || return 0
  log=$dir/.gtmworks-updater.log
  fallback=
  probed=
  pages_alone=
  pages_switch=
  # Update now is a person's own choice and never waits (#2119, #2889).
  if [ "$why" = auto ] && ! auto_due; then return 0; fi
  # #3504: while a verified pair handoff is active or a rolled-back candidate still serves retained clients, a later
  # update is held (stays due, without a failure pause); receiving the retired/closed journal lets it make progress.
  if [ "$why" = auto ] && [ -f "$dir/$warm_state_file" ]; then
    warm_load_state
    case "$warm_s_phase" in
      active)
        wait_line "The automatic update waits: a verified warm-up pair is still active in $dir; a third version is not warmed while it serves."
        return 0;;
      rolled-back)
        wait_line "The automatic update waits: the rolled-back candidate still has retained clients in $dir; a third version is not warmed until no client holds it."
        return 0;;
    esac
  fi
  # #3503: on the designated automatic main install, an automatic update needs an eligible published pair. A held
  # decision keeps the update due (no failure pause) and re-evaluates on the next run; an unsafe change is held even
  # at the aged 04:00 fallback, and a repair never bypasses the decision.
  eligibility_proof=
  if [ "$why" = auto ] && ! switch_on && [ "$(recorded)" = main ] && [ -e "$(designation_marker)" ]; then
    eligibility_tag_checked=yes
    eligibility_target_digest=$probed
    if [ -n "$repair" ]; then
      eligibility_tag_checked=no
      eligibility_target_digest=
      pending_ref=$(pending)
      case "$pending_ref" in main@sha256:*) eligibility_target_digest=${pending_ref#main@};; esac
      if [ -z "$eligibility_target_digest" ]; then
        pending_ref=$(sed -n 's/^release_image=//p' install.sh 2> /dev/null || true)
        case "$pending_ref" in *:main@sha256:*) eligibility_target_digest=${pending_ref##*@};; esac
      fi
    fi
    if eligibility_gate "$eligibility_target_digest" "$eligibility_tag_checked"; then
      eligibility_proof=$eligibility_proof_value
    else
      wait_line "The automatic update is held: ${eligibility_reason:-the eligibility decision held this update} (${eligibility_code:-missing-evidence})."
      return 0
    fi
  fi
  before=$(cat .install-release 2> /dev/null || true)
  back=$(running_version)
  if [ "$why" = request ]; then updates updating > /dev/null; else updates checked > /dev/null; fi
  # The update's output can hold the one-time setup link while first run is open: the log is the install user's alone.
  ( umask 077; : > "$log" )
  fallback_agents='no Agent is working'
  [ -z "$pages_alone" ] || fallback_agents='the Agents that work are left running'
  [ -z "$fallback" ] || printf 'The automatic update runs at %s:00: it waited %s without a quiet hour, and %s.\n' "$fallback_hour" "$(minutes $((now - since)))" "$fallback_agents" >> "$log"
  if [ -n "$repair" ]; then say "The updater runs gtmworks install ($why) to finish the update that did not finish, from gtmworks ${back:-(unrecorded)}; its output is in $log."
  else say "The updater runs gtmworks update ($why), from gtmworks ${back:-(unrecorded)}; its output is in $log."; fi
  status=0
  # An automatic update names the moment it was decided, so it holds when someone comes back before it switches (#3079).
  # It was decided when auto_due began to read the install (its `now`), before the registry and the row were read again.
  decided=
  [ "$why" != auto ] || decided=$now
  # Its stages (#3098): each update writes them to its own file, read below when it fails; Update now's also go on the
  # row the install owner's progress window reads.
  rm -f "$dir/$progress_file"
  # When the backup an earlier try kept was taken, read before this try uses it and removes its record.
  kept_since=$(waiting_line 3)
  progress=file
  [ "$why" != request ] || progress=row
  if [ -n "$eligibility_proof" ]; then
    export GTMWORKS_ELIGIBILITY_PROOF="$eligibility_proof" GTMWORKS_ELIGIBLE_TARGET="$eligibility_target_ref" \
      GTMWORKS_ELIGIBLE_TAG_DIGEST="$eligibility_target_digest" GTMWORKS_ELIGIBLE_TAG_CHECKED="$eligibility_tag_checked"
  fi
  GTMWORKS_UPDATE_PROGRESS=$progress GTMWORKS_AUTOMATIC_UPDATE=$decided GTMWORKS_AUTOMATIC_FALLBACK=$fallback GTMWORKS_PAGES_ALONE=$pages_alone GTMWORKS_PAGES_SWITCH=$pages_switch GTMWORKS_SWITCH_SEEN=$(switch_seen) GTMWORKS_FINISH=$repair sh "$dir/gtmworks.sh" --command --dir "$dir" "$updater_step" >> "$log" 2>&1 || status=$?
  # The database it saved beside a kept backup is for putting that backup back, below.
  unfinished || forget_update_dump
  # Someone came back, or an Agent began working, after it was decided (#3079): nothing was switched, and it stays due,
  # with the time it has waited, for the next quiet hour or its fallback. It is not a failure, so no hour's pause.
  if [ "$status" -eq "$waits_status" ] && [ "$why" = auto ]; then
    say "$(grep '^The automatic update waits: ' "$log" | tail -n 1)"
    [ -z "$pages_switch" ] || pages_waiting "$(switch_held)"
    return 0
  fi
  [ -z "$pages_switch" ] || pages_waiting "$(switch_held)"
  # The installer could not take its lock, so the update changed nothing: it waits for the next run (#1596). An automatic
  # one stays due, with the time it has waited.
  if [ "$status" -eq 75 ]; then
    if [ "$why" = auto ] || updates requested > /dev/null; then
      say 'Another install step holds the install lock: the update waits for the next run of the updater.'
      return 0
    fi
    say "Another install step holds the install lock, and the updater could not record that the update waits: see $log." >&2
    return 1
  fi
  # An update that had to run ends the wait, whether it worked or failed. A failed one, automatic or Update now, pauses
  # the next automatic one for an hour from when it ended, as a failed Update now pauses the button (ADR 0058): a quiet
  # install never repeats a backup-and-restore cycle every minute.
  rm -f "$due_file"
  [ "$status" -eq 0 ] || date +%s > "$failed_file"
  if [ "$status" -eq 0 ] && switch_on; then pages_waiting ''; fi
  if [ "$status" -eq 0 ]; then
    if [ "$(cat .install-release 2> /dev/null || true)" = "$before" ]; then
      # Nothing newer behind the tag it read: that tag is not asked about again until it moves.
      [ -z "$probed" ] || printf '%s\n' "$probed" > "$checked_file"
      # A request that finds nothing newer is recorded as `current`, with the version still running, so the Owner is told
      # they are already on the newest instead of the offer coming back (#468).
      [ "$why" = auto ] || updates current "$back" "$attempt" > /dev/null
      say "gtmworks ${back:-(unrecorded)} is the newest of its channel: nothing to update."
    else
      updates updated "$(running_version)" "$attempt" > /dev/null
      say "Updated to gtmworks $(running_version)."
    fi
    return 0
  fi
  # The update records the release it runs only once it serves healthy. A new record means the new version came up and
  # something after it failed: it stays. No record means it started and did not come up, after its migrations may have
  # run, so the backup it took goes back with the version from before.
  after=$(cat .install-release 2> /dev/null || true)
  if [ -n "$after" ] && [ "$after" != "$before" ]; then
    updates updated "$(running_version)" "$attempt" > /dev/null || true
    say "gtmworks $(running_version) came up healthy, then the update stopped on a later step: see $log." >&2
    return 1
  fi
  # How it ended, for the install owner (#3098), told only from what the update did: a failure before the release's
  # installer ran switched nothing (kept), unless its backup said it left something stopped; after it ran, the previous
  # release is restored only when the update said it serves again on its own files (its put-back finished: the record alone
  # stays the same when both runs stopped before switching anything); no record means the updater puts the backup back,
  # which restores it when it finishes, and anything else cannot be confirmed. A backup that found too little space says so.
  failed_stage=$(reported_stage)
  recovery=unconfirmed
  reason=
  # So does Docker, of a download the disk had no room for.
  ! grep -qi -e '^Not enough free space in ' -e 'no space left on device' "$log" || reason=space
  # The release from before serves again on its own record while the install's files stay the release it moved to (#3411):
  # the next quiet hour, or Update now, finishes that release. Finishing it is the only way on, so nothing is put back
  # from a backup: its migrations may have run. A run that left no record at all is put back from its backup below, save
  # the finish itself: gtmworks install records no release while it runs and took no backup, and the update it finishes
  # already ran this release's migrations, so a finish that fails again still waits to finish.
  if { [ -n "$after" ] || [ -n "$repair" ]; } && unfinished; then
    reason=unfinished
    [ -n "$failed_stage" ] || failed_stage=install
    # A database the update stopped before migrating still has the reasons from before #3411 and refuses this one: the
    # failure is then recorded with no reason rather than lost.
    updates failed "$(running_version)" "$failed_stage" "$recovery" "$reason" "$attempt" > /dev/null 2>&1 \
      || updates failed "$(running_version)" "$failed_stage" "$recovery" '' "$attempt" > /dev/null || true
    say "The update did not finish; gtmworks $(running_version | grep . || echo '(unrecorded)') stays on its files. The updater finishes it in the next quiet hour, or when Update now is pressed. See $log." >&2
    return 1
  fi
  if [ -n "$after" ] && [ "$after" = "$before" ]; then
    case "$failed_stage" in
      ''|download) recovery=kept;;
      backup) grep -q '^Not everything the backup stopped started again' "$log" || recovery=kept;;
      *) ! grep -q 'keeps serving, on its own files again\.$' "$log" || recovery=restored;;
    esac
  fi
  if [ -z "$after" ]; then
    archive=$(sed -n 's/^Backup: //p' "$log" | tail -n 1)
    # An update that left the Agents alone copied only the database (#4493), so only that goes back.
    [ -n "$archive" ] || archive=$(sed -n 's/^Database copy: //p' "$log" | tail -n 1)
    if { [ -f "$archive" ] || names_store_backup "$archive"; } && [ -n "$back" ]; then
      ! put_back || recovery=restored
    else
      say "The new version did not come up healthy, and putting gtmworks ${back:-(unrecorded)} back did not finish: run gtmworks install." >&2
    fi
  fi
  updates failed "$(running_version)" "$failed_stage" "$recovery" "$reason" "$attempt" > /dev/null || true
  say "The update failed; gtmworks $(running_version | grep . || echo '(unrecorded)') runs. See $log." >&2
  return 1
}
op_switch() {
  check_prerequisites
  in_install
  check_project_owner
  case "$operation" in update-button) step=button-$setting;; *) step=auto-$setting;; esac
  updates "$step" > /dev/null \
    || fail "Could not change it: the database of $dir is not running (see gtmworks status), or comes from before Update now (gtmworks update brings it). Nothing was changed."
  case "$step" in
    button-on) say 'Update now is on: Administrators see the button when a newer gtmworks is out, and the updater installs it when one of them asks.';;
    button-off) say 'Update now is off: Administrators see no button, and the updater ignores any request. Update with: gtmworks update';;
    auto-on) say "Automatic updates are on: the updater installs each newer gtmworks of this install's channel by itself, backing up first, once an hour has passed with no one using gtmworks and no Agent working; while it stays quiet, each newer version goes in the minute it is out. An update that finds no quiet hour for 24 hours runs at 04:00, once no Agent is working. On the main channel a working Agent holds only its own Company's Agents, which take the version by themselves once they have finished.";;
    auto-off) say 'Automatic updates are off: a newer gtmworks waits for an Administrator to click Update now, or for gtmworks update.';;
  esac
  [ -n "$(updater_kind)" ] || say 'The updater is not installed on this machine yet: run gtmworks install.'
}
# How the updater runs here: a systemd user timer, cron, both (#4499), or nothing yet.
updater_kind() {
  cron_line=
  if crontab -l 2> /dev/null | grep -qF '# gtmworks updater'; then cron_line=yes; fi
  if timer_enabled; then
    if [ -n "$cron_line" ]; then echo 'a systemd user timer and a cron line, both every minute (run gtmworks install to keep the timer alone)'
    else echo 'a systemd user timer, every minute'; fi
  elif [ -n "$cron_line" ]; then echo 'cron, every minute'; fi
}
updater_units() { printf '%s' "${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"; }
# Whether the updater's timer is enabled, read from the link systemd keeps on disk for it: a run from cron has no way to
# the user's systemd (no XDG_RUNTIME_DIR), and the timer runs all the same (#4499).
timer_enabled() { [ -L "$(updater_units)/timers.target.wants/gtmworks-updater.timer" ]; }
# The updater's line out of the user's cron table, every other line as it was: the timer is this machine's one updater. The
# table is read whole before it is written back, and one without the line is not written.
drop_cron_updater() {
  table=$(crontab -l 2> /dev/null) || return 0
  printf '%s\n' "$table" | grep -qF '# gtmworks updater' || return 0
  table=$(printf '%s\n' "$table" | grep -vF '# gtmworks updater' || true)
  { [ -z "$table" ] || printf '%s\n' "$table"; } | crontab - > /dev/null 2>&1 \
    || say "Could not take the gtmworks updater's old line out of cron, so it runs beside the systemd timer: remove the line that ends in '# gtmworks updater' with crontab -e."
}
# The updater's timer, as the user who installs: a systemd user timer, or cron where systemd user units are missing. It
# runs the gtmworks command with the PATH and DOCKER_HOST of this run, so it reaches the same Docker. Written again by
# every install and update. A machine has one updater (#4499): an enabled timer stays the one when this run cannot reach
# systemd, and wherever the timer is the updater its cron line goes.
install_updater() {
  command=$HOME/.local/bin/gtmworks
  # Each value whole, one per line: a PATH may hold spaces (WSL's /mnt/c/Program Files) or `%`, which cron reads as a
  # newline and systemd as a specifier.
  environment=$(printf 'PATH=%s\n' "$PATH"; [ -z "${DOCKER_HOST:-}" ] || printf 'DOCKER_HOST=%s\n' "$DOCKER_HOST")
  if systemctl --user show-environment > /dev/null 2>&1; then
    units=$(updater_units)
    mkdir -p "$units"
    {
      printf '%s\n' '[Unit]' 'Description=gtmworks updater: Update now and automatic updates' '' '[Service]' 'Type=oneshot'
      printf '%s\n' "$environment" | sed 's/%/%%/g; s/["\\]/\\&/g; s/.*/Environment="&"/'
      printf 'ExecStart="%s" updater\n' "$command"
    } > "$units/gtmworks-updater.service"
    printf '%s\n' '[Unit]' 'Description=Run the gtmworks updater every minute' '' '[Timer]' 'OnBootSec=1min' 'OnUnitActiveSec=1min' '' \
      '[Install]' 'WantedBy=timers.target' > "$units/gtmworks-updater.timer"
    if ! { systemctl --user daemon-reload && systemctl --user enable --now gtmworks-updater.timer; } > /dev/null 2>&1; then
      say "Could not start the gtmworks updater's systemd timer, so Update now and automatic updates wait for it: run gtmworks install again. gtmworks update still works."
      return 0
    fi
    drop_cron_updater
    # A user's timers run only while they are signed in, unless systemd keeps their services running (linger).
    if [ "$(loginctl show-user "$(id -un)" -p Linger --value 2> /dev/null)" != yes ] && ! loginctl enable-linger > /dev/null 2>&1; then
      say "The gtmworks updater runs while $(id -un) is signed in to this server. To keep it running always: sudo loginctl enable-linger $(id -un)"
    fi
    say 'The gtmworks updater runs every minute (a systemd user timer): Update now, and automatic updates (gtmworks auto-update on).'
  elif timer_enabled; then
    drop_cron_updater
    say "The gtmworks updater stays the systemd user timer that is enabled here: this run could not reach the user's systemd, so its unit is as it was. If this machine no longer runs systemd, remove $(updater_units)/timers.target.wants/gtmworks-updater.timer and run gtmworks install again."
  elif command -v crontab > /dev/null 2>&1; then
    # env runs the command with each quoted NAME=value: a quoted assignment alone would be read as the command's name.
    entry="* * * * * env $(printf '%s\n' "$environment" | while IFS= read -r pair; do printf '%s ' "$(quote "$pair")"; done | sed 's/%/\\%/g')$(quote "$command") updater > /dev/null 2>&1 # gtmworks updater"
    # The table is read whole before it is written back: the other lines in it stay as they were.
    table=$(crontab -l 2> /dev/null | grep -vF '# gtmworks updater' || true)
    if ! { [ -z "$table" ] || printf '%s\n' "$table"; printf '%s\n' "$entry"; } | crontab - > /dev/null 2>&1; then
      say "Could not add the gtmworks updater to cron, so Update now and automatic updates wait for it: run gtmworks install again. gtmworks update still works."
      return 0
    fi
    say 'The gtmworks updater runs every minute (cron): Update now, and automatic updates (gtmworks auto-update on).'
  else
    say 'This machine has no systemd user timers and no cron, so the gtmworks updater is not installed: Update now and automatic updates need it. gtmworks update still works.'
  fi
}

case "$operation" in
  sign-in) op_signin;;
  update-button|auto-update) op_switch;;
  pages-switch) op_pages_switch;;
  backup-store) op_backup_store;;
  company) "op_company" "$@";;
  install-owner) op_install_owner;;
  *) "op_$operation";;
esac
}
main "$@"
