#!/usr/bin/env bash
# The helpers the install proof's areas share (#402), sourced by scripts/ci-install-check.sh: each is written once, here,
# so a change to how the install is reached, to an Engine's address or to the key of its Engine is made in one place.
# The file defines functions, two addresses and the checks' helper images; it prints no check of its own.
#
# The helper images the checks run, each pinned by digest and named once here (#3164): CI's install machine reads
# Docker Hub through mirror.gcr.io first (scripts/ci-install-machine.sh), and a digest lets no registry change what runs,
# as the install's own images are pinned. scripts/ci-install-machine.sh images lists them from these lines.
node_image='node:22.14.0-alpine3.21@sha256:9bef0ef1e268f60627da9ba7d7605e8831d5b56ad07487d24d1aa386336d1944'
alpine_image='alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab'
curl_image='curlimages/curl:8.12.1@sha256:94e9e444bcba979c2ea12e27ae39bee4cd10bc7041a472c4727a558e213744e6'
registry_image='registry:2.8.3@sha256:a3d8aaa63ed8681a604f1dea0aa03f100d5895b6a58ace528858a7b332415373'
# The proxy area's HTTPS proxy (#3598).
caddy_image='caddy:2.11.9@sha256:ba5419d52b77fc3e52d78418342ed27f009d9d36dbae790d12a5dfbbde1b4ab7'
#
# A failure keeps the sentence and the prefix of the area that prints it: fail_prefix names the step the area ran in
# before the move (#402).
# An area that names a file in fail_log keeps there what it found wrong (pages-switch, #5322).
fail() { echo "${fail_prefix}$1" >&2; [[ -z ${fail_log:-} ]] || echo "$1" >> "$fail_log"; exit 1; }
# An area's `install.sh update "$INSTALL_REF"` downloads that commit's source, while the install it updates and the image
# its checks run in come from this checkout: a source other than the checkout (a pull request's head behind its merge
# with main) has the Engine load another plugin revision than the image expects, and the checks after it wait out their
# job (#1181). Each such area asks first, so that difference fails at once with both commits named.
update_source_is_checkout() {
  local checkout; checkout=$(git rev-parse HEAD) || fail 'the checked-out commit is read before the update'
  [ "${INSTALL_REF:-}" = "$checkout" ] || fail "the update source ${INSTALL_REF:-(no INSTALL_REF)} is not the checked-out commit $checkout"
}
# The failed update prints the update's own log before its sentence.
fail_update() { cat update.log >&2; fail "$1"; }
# An area starts from the proof's own sentence and the summary trap (#402, #411), so no area relies on what an earlier
# one set: the trap prints a fixed-field summary of the web and gateway logs (never log text) while the install still
# exists, and keeps the status. The job's last step removes the Docker machine; the update area turns the summary off,
# as the release and one-line steps never printed it.
# The rollback area's failing migration leaves the checkout. An update unpacks its source as root, so the folder may be
# root's by then and the file goes through a container.
remove_failing_migration() {
  rm -f supabase/migrations/99999999999999_failure.sql 2> /dev/null \
    || docker run --rm -v "$PWD/supabase/migrations:/migrations" "$alpine_image" rm -f /migrations/99999999999999_failure.sql
}
area_setup() {
  fail_prefix='install check failed: '
  # The rollback area's failing migration stays in the checkout when that area stops on a failed check: no later area
  # in the same checkout (./ci.sh install, all of them) applies it.
  remove_failing_migration
  trap 'status=$?; if [ "$status" -ne 0 ]; then bash scripts/install-diagnostics.sh || true; fi; exit "$status"' EXIT
}
# The updater of the install in this folder, run again while the Company of Engine folder $1 waits because an Agent works or
# its Engine could not be read, as the timer does on an install: an Engine up for a moment may answer neither way yet
# (#5217). It returns once that Company waits for neither, or after three minutes; what runs then is the caller's to check.
updater_until_read() {
  local deadline=$((SECONDS + 180)) why
  while :; do
    GTMWORKS_ENGINE_WAIT=120 gtmworks updater || return 1
    why=$(awk -v engine="$1" '$1 == engine { print $5 }' .gtmworks-agents-waiting) || return 1
    case "$why" in working|unread) ;; *) return 0;; esac
    [ "$SECONDS" -lt "$deadline" ] || return 0
    echo "The updater looks again: the Company of $1 waits ($why)."
    sleep 5
  done
}
# The updater's timer the line put on this machine (get.sh install_updater), stopped while an area puts an install's
# files in place by hand and started again after (#3393): it runs every minute and would act on the files mid-way, as it
# does on a person's (get.sh drop_gone_addons). A systemd user timer stops; a cron line leaves the table, kept in
# $RUNNER_TEMP, and goes back on resume. It returns once no run of the updater for the install in $1 is left, or fails
# after five minutes.
pause_updater_timer() {
  paused_timer=
  if systemctl --user is-active --quiet gtmworks-updater.timer 2> /dev/null; then
    systemctl --user stop gtmworks-updater.timer || return 1
    paused_timer=systemd
  elif crontab -l 2> /dev/null | grep -F '# gtmworks updater' > /dev/null; then
    crontab -l > "$RUNNER_TEMP/updater-crontab" || return 1
    { grep -vF '# gtmworks updater' "$RUNNER_TEMP/updater-crontab" || true; } > "$RUNNER_TEMP/updater-crontab-paused"
    crontab "$RUNNER_TEMP/updater-crontab-paused" || return 1
    paused_timer=cron
  fi
  # pgrep reads a pattern, so the folder's own characters are escaped (as scripts/install-lane-machine.sh does).
  local run
  run=$(printf '%s' "gtmworks.sh --command --dir $1 updater" | sed 's/[][\.*^$+?(){}|]/\\&/g')
  for _ in $(seq 1 300); do pgrep -f -- "$run" > /dev/null || return 0; sleep 1; done
  return 1
}
resume_updater_timer() {
  case "$paused_timer" in
    systemd) systemctl --user start gtmworks-updater.timer;;
    # The table as the pause left it gets back the one it had, so the updater's line keeps its place among the table's
    # settings (SHELL, PATH). A table changed meanwhile keeps its change, and the updater's line goes back at its end. A
    # table that cannot be read is never taken for an empty one: the one from before the pause goes back.
    cron)
      local table
      if ! table=$(crontab -l 2> /dev/null) || [ "$table" = "$(cat "$RUNNER_TEMP/updater-crontab-paused")" ]; then
        crontab "$RUNNER_TEMP/updater-crontab"
      else
        table=$(printf '%s\n' "$table" | grep -vF '# gtmworks updater') || true
        { [ -z "$table" ] || printf '%s\n' "$table"; grep -F '# gtmworks updater' "$RUNNER_TEMP/updater-crontab"; } | crontab -
      fi;;
  esac
}
# The nightly backup (#4493) is due at an hour of the clock, and a run of the updater that takes it looks at no update. This
# keeps it out of an area's runs whatever hour they cross: last taken now, and due twelve hours from this one. A moment in
# the future does not: the updater counts it as none and writes its own, so a run across 03:00 took the backup (#5262).
# The hour is exported for the runs the area starts, and given to the user's systemd for those of the timer the line put on
# this machine (the one-line area's, whose unit names only PATH and DOCKER_HOST). A machine with cron alone keeps 03:00 for
# that timer.
nightly_backup_far() {
  export GTMWORKS_BACKUP_NIGHTLY_HOUR=$(( (10#$(date +%H) + 12) % 24 ))
  systemctl --user set-environment "GTMWORKS_BACKUP_NIGHTLY_HOUR=$GTMWORKS_BACKUP_NIGHTLY_HOUR" 2> /dev/null || true
  date +%s > .gtmworks-nightly-backup
}
# The install's own Compose project and its database (docker-compose.install.yml).
compose() { docker compose --env-file .env.install -f docker-compose.install.yml "$@"; }
db() { compose exec -T db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -At "$@"; }
# The stack's superuser over the container's own socket: for an Add-on's tables, which `postgres` does not reach (#1367).
admin_db() { compose exec -T db psql -X -h /var/run/postgresql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -At "$@"; }
migrations() { db -c 'select name from gtmworks_install.schema_migrations order by name'; }
# Waits until the worker made the main Agent of Company $1 on its profile $2: its last step of a new Company, after the
# profile is in the Engine with its tools written, so a worker stopped once this answers leaves nothing half made (#5664).
main_agent_made() {
  local attempt
  for attempt in $(seq 1 180); do
    [[ $(db -c "select count(*) from public.hermes_agents where company_id='$1' and profile='$2' and is_default") == 1 ]] && return 0
    sleep 1
  done
  return 1
}
# The install's secrets no Engine, sandbox or exit may hold, as the NAME=value lines the keys scan reads on stdin (#4472).
# SUPABASE_JWT_SIGNING_KEYS is a JSON list, so its private part has a line of its own: a copy of that part written any
# other way is found too. A list without it is refused, so no scan passes for want of it.
install_secrets() {
  local private
  private=$(sed -n 's/^SUPABASE_JWT_SIGNING_KEYS=.*"d":"\([^"]*\)".*/\1/p' .env.install)
  [[ $private =~ ^[A-Za-z0-9_-]{43}$ ]] || { echo '.env.install holds no private part of SUPABASE_JWT_SIGNING_KEYS to scan for' >&2; return 1; }
  grep -E '^(POSTGRES_PASSWORD|PGSODIUM_ROOT_KEY|SUPABASE_JWT_SECRET|SUPABASE_JWT_SIGNING_KEYS|SUPABASE_JWT_VERIFY_KEYS|SUPABASE_SERVICE_ROLE_KEY|WEBHOOK_ENCRYPTION_KEY|SETUP_CODE)=' .env.install || return 1
  printf 'SUPABASE_JWT_SIGNING_KEY_PRIVATE=%s\n' "$private"
}
# Each install service's own address on the install network, so the Engine-network probe checks addresses as well
# as names, which do not resolve there (#378, S5).
install_service_ips() {
  for service in db auth rest storage gateway; do
    address=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(compose ps -q "$service")")
    printf '%s=%s,' "$service" "$address"
  done | sed 's/,$//'
}
# One value of an Engine's own file (.engines/<name>/.env): its container name, volume, network or key (#385). The
# folder is the Engine's own, with or without its trailing slash.
engine_value() { sed -n "s/^ENGINE_$2=//p" "$1/.env"; }
# What an Engine that ran Agents holds (#1803, ADR 0048), written in the running Engine $1 as its own user: its uv cache
# with a relative link inside it, a dependency environment under installs/ with an absolute link into the Engine's image
# and a file uv hard-linked from the cache (under a key that is not the Engine's own install, so the Engine keeps
# starting), an isolated tool environment linked the same way, and, elsewhere in its volume, a file with a link inside
# the volume, one that climbs out of it and an absolute one. A backup leaves all of these out but links-1803/kept.md.
seed_engine_links() {
  docker exec "$1" sh -ec '
    cd /opt/data
    mkdir -p cache/uv/archive-v0/abc cache/uv/wheels installs/0123456789abcdef/environments/gen1/venv/bin environments/tool/venv/bin links-1803
    echo cached > cache/uv/archive-v0/abc/file
    ln -s ../archive-v0/abc cache/uv/wheels/abc
    echo "{}" > installs/0123456789abcdef/facts.json
    ln -s /opt/hermes/tools/python-3.14.9/bin/python3 installs/0123456789abcdef/environments/gen1/venv/bin/python
    ln cache/uv/archive-v0/abc/file installs/0123456789abcdef/environments/gen1/venv/file
    ln -s /opt/hermes/tools/python-3.14.9/bin/python3 environments/tool/venv/bin/python
    echo kept > links-1803/kept.md
    ln -s kept.md links-1803/inside.md
    ln -s ../../../etc links-1803/climbs
    ln -s /opt/hermes/tools links-1803/absolute
    chown -Rh hermes:hermes cache installs environments links-1803
  '
}
# The entries of the archive list $1 that the seed above put in the Engine folder $2 and a backup leaves out.
seeded_links_in() { grep -E "^engines/$2/(cache/uv/(archive-v0|wheels)|installs/0123456789abcdef|environments/tool)(/|\$)|^engines/$2/links-1803/(inside\.md|climbs|absolute)\$" "$1"; }
# The first Engine (ADR 0018): its addresses on the install network, the container that runs it, and the key in its own
# file, which is never in the install's environment (#385).
engine_address=http://gtmworks-engine-first:8642
engine_management=http://gtmworks-engine-first:9119
first_engine_id() { docker ps -q --filter 'name=^gtmworks-engine-first$'; }
first_engine_key() { engine_value .engines/first KEY 2> /dev/null || true; }
# A node check inside the installed web container against the first Engine's own addresses (ADR 0011), with that
# Engine's key in its environment by name: the addresses and the key the install keeps, written once for every area
# (#378, #408). The check is one of scripts/check-install-*.mjs, its input on stdin or in its argument.
engine_node() {
  ENGINE_KEY="$1" compose exec -T -e ENGINE_KEY -e HERMES_ADDRESS="$engine_address" \
    -e HERMES_MANAGEMENT_ADDRESS="$engine_management" -e GTMW_MCP_KEY -e GTMW_MCP_FILE -e GTMW_MCP_NEW_KEY ${EXPECTED_SOUL_B64:+-e EXPECTED_SOUL_B64} \
    web node --input-type=module "${@:2}"
}
# Wait, up to the given seconds, for the named Engine container to be healthy; the caller names the step it waited for
# (#382). Fails when it never is.
engine_healthy() {
  for attempt in $(seq 1 "$2"); do
    [[ $(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{end}}' "$1") == healthy ]] && return 0
    sleep 1
  done
  return 1
}
# Every TCP port one Engine listens on, read from inside its own container: /proc/net/tcp and tcp6 list a listening socket
# as state 0A, with its port in hex after the last colon of the address (#393). The work-network check probes every one of
# them on the Engine's work-network address, so a listener that moves to the wildcard address is caught on any port.
engine_listen_ports() {
  docker exec "$1" sh -ec 'cat /proc/net/tcp /proc/net/tcp6 2> /dev/null || cat /proc/net/tcp 2> /dev/null || true' | while read -r _ address _ state _; do
    [ "${state:-}" = 0A ] || continue
    printf '%d\n' "$((16#${address##*:}))"
  done | sort -un | paste -sd, -
}
# The second Company on an Engine of its own, made by the command a person runs (#382): the caller names its failure and
# where the output goes; an area running a release's own installer names that script instead.
# Any argument after the installer's path is passed to `company add`, such as the sandbox limits (#396).
second_company() { sh "${1:-scripts/install.sh}" company add --name 'Second Company' --owner proxy-owner@example.com "${@:2}" && main_agent_plugin_settled; }
# gtmworks's plugin arrives with the install, mounted read-only where the Engine scans its bundled plugins, and the managed
# configuration enables it (#1056): every check after first run, after a Company is added and after an update waits until
# the Engine's own start has loaded it, so none meets it mid-start.
# An install of a release without the plugin (the release areas' older ones) has nothing to wait for.
main_agent_plugin_settled() {
  local check="${root:-$PWD}/scripts/check-install-main-agent.mjs"
  [ -f "$check" ] || return 0
  local web; web=$(compose ps -q web 2> /dev/null) || return 0
  [ -n "$web" ] && docker exec "$web" test -f /app/lib/engine/gtmworks-plugin/plugin.yaml 2> /dev/null || return 0
  engine_node "$(first_engine_key)" - settled < "$check"
}
# #1056: gtmworks never restarts a gateway. The Engine records each gateway start in /opt/data/gateway-starts.log, in its
# own volume; the count is read before the installer and again after it: exactly one more is the updated Engine's own
# start at the update, and two or more include a restart by gtmworks (or a crashing Engine). The plugin offered at this
# release's revision is checked by main_agent_plugin_settled's settled step.
gateway_starts_count() {
  docker exec "$1" sh -ec 'wc -l < /opt/data/gateway-starts.log' 2> /dev/null | tr -d '[:space:]'
}
plugin_gateway_no_restart() {
  local before=$1 after=$2 backed_up=${3:-no} most=1
  # Same revision: Compose may leave the healthy Engine running (0). A changed service/plugin: it starts once (1). An
  # update that backed the install up before a drop (#1295) stopped every Engine for the copy and started it again as it
  # was, so it starts once more (2). More, or a count falling, is a restart or a lost ledger.
  [ "$backed_up" != yes ] || most=2
  [ -n "$before" ] && [ -n "$after" ] && [ "$after" -ge "$before" ] && [ "$((after-before))" -le "$most" ]
}
# Whether an update whose output is in $1 backed the install up before a drop and its backup passed its check (#1295).
backed_up_before_drop() { if grep -qx 'The backup passed its check.' "$1"; then echo yes; else echo no; fi; }
# The app image a source install runs, from its compose file's `web` service: CI loads the run's one build under this
# tag and the release areas tag their test releases from it, so a tag change is made in that file alone (#411).
web_image_tag() { sed -n '/^  web:$/,/^  [a-z]/s/^    image: //p' docker-compose.install.yml | head -n 1; }
# The tag a source install builds the Plan board Add-on's image under (#1366), which the release areas publish (#1546).
plan_board_image_tag() { sed -n '/^  plan-board:$/,/^  [a-z]/s/^    image: //p' docker-compose.install.yml | head -n 1; }
# The data a backup must bring back (#349), written and read through the engine contract inside the installed web
# container: a line of an Agent's SOUL.md and each Company's knowledge live only in the Engine's volume, not in the
# database, so the backup area writes them before its archive and reads them back after the restore.
lifecycle() { engine_node "$(first_engine_key)" - "$1" < scripts/check-install.mjs; }
# An Outside assistant's first connection (#3065, scripts/check-install-outside-assistant.mjs) to the install at the
# origin $1, as its first run's Owner in Proxy Company; the arguments after it go to `docker run` (the HTTPS proxy's host
# and CA, a session kept from before an update, CHECK_STEP). Nothing it prints holds a token, a code or a client id.
outside_assistant_check() {
  docker run --rm -i --network host --env-file <(grep -E '^(NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' .env.install) "${@:2}" \
    -e APP_ORIGIN="$1" -e SIGN_IN_EMAIL=proxy-owner@example.com -e SIGN_IN_PASSWORD=proxy-owner-password -e COMPANY='Proxy Company' \
    "$node_image" node --input-type=module - < "$root/scripts/check-install-outside-assistant.mjs"
}
# Each Engine is its own Compose project (ADR 0018), so removing the install removes every one of them: the first
# Engine, every Company's Engine under .engines/, and the one container a release before #385 ran an Engine in. Each
# Engine's Screen driver (#711) stays after it exits with the Engine's data volume mounted, so it goes before the volumes:
# left behind, it keeps the volume and the next install's Engine starts on the removed one's data (#850).
remove_engine() {
  for folder in .engines/*/; do
    [ -f "$folder/.env" ] || continue
    name=$(engine_value "$folder" NAME)
    volume=$(engine_value "$folder" VOLUME)
    network=$(engine_value "$folder" NETWORK)
    slug=${name#gtmworks-engine-}
    docker rm -f "$name" "gtmworks-sandbox-$slug" "gtmworks-exit-$slug" "gtmworks-screen-driver-$slug" > /dev/null 2>&1 || true
    docker volume rm "$volume" "gtmworks-work-$slug" "gtmworks-sandbox-hostkey-$slug" > /dev/null 2>&1 || true
    docker network rm "$network" "gtmworks-work-$slug" "gtmworks-exit-$slug" > /dev/null 2>&1 || true
  done
  docker rm -f gtmworks-engine-first gtmworks-sandbox-first gtmworks-exit-first gtmworks-screen-driver-first > /dev/null 2>&1 || true
  docker volume rm gtmworks-install_hermes gtmworks-work-first gtmworks-sandbox-hostkey-first > /dev/null 2>&1 || true
  docker network rm gtmworks-engine-first gtmworks-work-first gtmworks-exit-first > /dev/null 2>&1 || true
  docker rm -f gtmworks-install-hermes-1 > /dev/null 2>&1 || true
  remove_work_disks
  rm -rf .engines
}
# Every Company's work disk (#507), unmounted and deleted by the work sandbox image's own helper as the installer runs it,
# with its two volumes; its folder goes only once empty, so nothing on a disk still mounted is removed with it.
remove_work_disks() {
  local image folder
  image=$(cat .work-sandbox-image 2> /dev/null || echo gtmworks-work-sandbox:local)
  for folder in .work-disks/*/; do
    [[ -d $folder ]] || continue
    folder=${folder%/}
    docker volume rm "gtmworks-folder-${folder#.work-disks/}" "gtmworks-home-${folder#.work-disks/}" > /dev/null 2>&1 || true
    docker run --rm --privileged --pid host --network none --user 0 --entrypoint /usr/local/bin/work-disk \
      -v "$PWD/$folder:/disk" "$image" remove "$PWD/$folder" > /dev/null 2>&1 || true
    rmdir "$folder/fs" "$folder" 2> /dev/null || true
  done
  rmdir .work-disks 2> /dev/null || true
}
# With the addons profile, so an Add-on an install started by name goes with it, whatever Compose's version (#1546).
remove_install() { compose --profile addons down -v && remove_engine; }
# Whether a removed install left no Engine behind (#850): no container of an Engine, its sandbox, exit or Screen driver,
# and no Engine's data volume, so the next install starts on an empty one.
removed_install_left_nothing() {
  local containers volumes
  containers=$(docker ps -aq --filter 'name=^gtmworks-(engine|sandbox|exit|screen-driver)-') || return 1
  volumes=$(docker volume ls -q) || return 1
  [[ -z $containers ]] && ! grep -Eq '^(gtmworks-install_hermes|gtmworks-engine-.*)$' <<< "$volumes"
}
# Whether every Engine of a fresh install holds none of the given markers in its data volume (#850): a restore checked
# afterwards for what was written before the backup proves the restore brought it back, not a volume left behind.
fresh_engines_hold_none() {
  local engines engine
  # No running Engine proves nothing, so it fails.
  engines=$(docker ps -q --filter 'name=^gtmworks-engine-') && [[ -n $engines ]] || return 1
  for engine in $engines; do
    docker exec "$engine" sh -c 'for marker; do grep -rqsF -- "$marker" /opt/data && exit 1; done; exit 0' sh "$@" || return 1
  done
}
# An area starts on a fresh isolated Docker machine (#406): whatever an earlier area or an earlier run left there is
# removed first, settings and all, so an area never needs another one to have run and never carries its state.
reset_install() {
  # The release areas install a previous release in a folder of its own, and the one-line, updater and company-agents areas end with
  # their one-line installs running in one (#3681): one an earlier area left in the same checkout (./ci.sh install, all
  # of them, on one Docker machine) is taken down from that folder, with its volumes, first.
  for fixture in release-install stable-release-install sandbox-release-install staged-release-install rollback-release-install one-line-fresh updater-home/gtmworks company-agents-home/gtmworks; do
    [ -f "$fixture/.env.install" ] || continue
    (cd "$fixture" && remove_install) || return 1
    rm -f "$fixture/.env.install" 2> /dev/null || docker run --rm -v "$PWD/$fixture:/fixture" "$alpine_image" rm -f /fixture/.env.install
  done
  if [ -f .env.install ]; then remove_install || return 1; else remove_engine; fi
  rm -f .env.install
}
# Whether an install sends no email (#948, ADR 0019): no mailbox service is defined, no SMTP or mailer setting reaches
# Auth, and no inbox port is published. A fresh install proves it, and so does an update from a release that ran the
# mailbox, which a Compose up alone would leave running.
no_mailbox() {
  local services config
  services=$(compose config --services) || fail 'read the install services'
  config=$(compose config) || fail 'read the install configuration'
  if grep -qx mail <<< "$services"; then fail 'the install has no mail service'; fi
  if grep -qE 'GOTRUE_(SMTP|MAILER)_' <<< "$config"; then fail 'the install sets no SMTP or mailer setting'; fi
  if docker ps -q --filter 'publish=8025' | grep -q .; then fail 'the install publishes no mailbox port'; fi
}
# The setup an area starts from (#407, #408, #409): the source install, its output kept in the log named by the one
# argument and its status kept under the proof's pipefail, and first run completed the way a browser does it on the
# local install, straight to the gateway: the setup form's submission with the setup code in its body makes the first
# Company and signs its Owner in, an Invite link joins a new Person on APP_ORIGIN with no email, and no key or code is
# printed (issue #40, #50, #948). first_install proves both steps, the repeat install still open between them; every
# other area runs them and carries on. The caller owns each failure sentence, so an area names the step it was in.
install_source() { sh scripts/install.sh 2>&1 | tee "$1"; }
complete_setup() {
  docker run --rm -i --network host --env-file <(grep -E '^(NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' .env.install) --env-file <(grep -E '^SETUP_CODE=' .env.install) \
    -e APP_ORIGIN=http://localhost:3000 -e CHECK_FRAMES=required \
    "$node_image" node --input-type=module - < scripts/check-install-proxy.mjs && main_agent_plugin_settled
}
# The Plan board Add-on driven through gtmworks's gate as first run's Owner (scripts/check-install-plan-board.mjs), step $1
# (request or gate) on the app origin $2; the rest are docker run options, such as the proxy area's certificate. The proxy
# area runs it on a source install, release-update on a release install it updated (#1546).
plan_board_check() {
  local step=$1 origin=$2
  shift 2
  docker run --rm -i --network host "$@" --env-file <(grep -E '^(NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' .env.install) \
    -e PLAN_BOARD_STEP="$step" -e APP_ORIGIN="$origin" -e SIGN_IN_EMAIL=proxy-owner@example.com -e SIGN_IN_PASSWORD=proxy-owner-password \
    "$node_image" node --input-type=module - < "$root/scripts/check-install-plan-board.mjs"
}
# What an Agent was told, and the sign-in its Company made, written in an Engine's own data before an update (#385,
# #483): the code word $3 in the memory of profile $2 on the Engine container $1, and a Claude sign-in on that Engine.
# The release areas write them on the release they update and read them back after it (scripts/check-install-update.mjs).
# The Engine is running, so its SQLite journal comes and goes in the profile and a chown over all of it fails on a
# vanished file (#606): the profile folder alone and the memories folder written here change hands, nothing else in it.
tell_engine() {
  docker exec -i "$1" sh -ec \
    'mkdir -p "/opt/data/profiles/$1/memories"; printf "%s\n" "The company code word is $2." >> "/opt/data/profiles/$1/memories/MEMORY.md"; chown hermes:hermes "/opt/data/profiles/$1"; chown -R hermes:hermes "/opt/data/profiles/$1/memories"' \
    sh "$2" "$3"
}
sign_in_engine() {
  docker exec -i "$1" sh -ec \
    'umask 077; printf "%s\n" "{\"accessToken\":\"install-check-token\",\"refreshToken\":\"install-check-refresh\",\"expiresAt\":4102444800000}" > /opt/data/.anthropic_oauth.json; chown hermes:hermes /opt/data/.anthropic_oauth.json'
}
# A fake model provider served from the web container stands in for a subscription (#382, #408): companies and agents
# both point the first Engine at it, so an Arabic message gets its reply with no sign-in.
point_engine_at_fake_model() {
  docker exec -i "$1" sh -ec 'cat > /opt/data/config.yaml; chown hermes:hermes /opt/data/config.yaml' <<'YAML' || fail 'point the Engine at the fake model'
model:
  provider: custom
  default: fake-model
  base_url: http://web:8080/v1
  api_key: fake-model-key
  context_length: 128000
YAML
  docker restart "$1" > /dev/null || fail 'restart the Engine'
  engine_healthy "$1" 60 || fail 'the Engine is healthy after configuration'
}
# Whether an Engine holds the settings a board worker needs (spec #831, #833). Its managed scope approves the worker's
# dangerous command: the dispatcher runs a Card's worker as a single-query Run, which refuses one unless
# `approvals.single_query_mode` is approve. Read from inside the Engine, at the managed scope's own path, so a template
# that mounts another file fails here; read whole before it is parsed, so no early exit of a pipe can pass for a match.
# And the Engine's own user has a temp folder short enough for the ssh backend's control socket, there and writable: with
# none set, Hermes gives a worker its profile's scratch, where the socket's path ran past a Unix socket's 108 bytes (CI run
# 45854207378). 50 characters is Hermes's own budget for a temp root that holds sockets (SOCKET_TMPDIR_MAX_LEN).
engine_board_settings() {
  local managed scratch
  managed=$(docker exec "$1" cat /etc/hermes/config.yaml) || return 1
  awk '/^[^[:space:]#]/ {section=$1} section == "approvals:" && $1 == "single_query_mode:" && $2 == "approve" {found=1} END {exit !found}' <<< "$managed" || return 1
  scratch=$(docker exec -u hermes "$1" sh -c 'test -n "$TMPDIR" && test -d "$TMPDIR" && test -w "$TMPDIR" && printf %s "$TMPDIR"') || return 1
  [[ $scratch == /* ]] && (( ${#scratch} <= 50 ))
}
# The Engine's Kanban attachments folder in its Company's work sandbox (spec #831, #843), asked of an Engine container (a
# name or an id): the sandbox mounts that one folder of the Engine's own data volume, read-only, at the Engine's own path,
# so the Agent working a Card opens a person's file where the Engine names it, and the sandbox's user cannot write there.
sandbox_card_files() {
  local name volume sandbox mount subpath
  name=$(docker inspect -f '{{.Name}}' "$1") || return 1
  volume=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/opt/data"}}{{.Name}}{{end}}{{end}}' "$1") || return 1
  sandbox=$(sandbox_of "${name#/}")
  mount=$(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/opt/data/kanban/attachments"}}{{.Type}} {{.Name}} {{.RW}}{{end}}{{end}}' "$sandbox") || return 1
  [[ -n $volume && $mount == "volume $volume false" ]] || return 1
  subpath=$(docker inspect -f '{{range .HostConfig.Mounts}}{{if eq .Target "/opt/data/kanban/attachments"}}{{with .VolumeOptions}}{{.Subpath}}{{end}}{{end}}{{end}}' "$sandbox") || return 1
  [[ $subpath == kanban/attachments ]] || return 1
  docker exec "$sandbox" test -d /opt/data/kanban/attachments || return 1
  ! docker exec "$sandbox" sh -c 'touch /opt/data/kanban/attachments/.gtmworks-write' 2> /dev/null
}
# The registry's own digest is the one named: Docker's containerd image store also lists the digest of a local tag.
publish() { docker push -q "localhost:5000/gtmworks:$1" > /dev/null && docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "localhost:5000/gtmworks:$1" | grep -m 1 '^localhost:5000/gtmworks@'; }
# The work sandbox image the source install built (or CI loaded), pushed beside the app image so a release file pins it
# as the app image is pinned (#392, ADR 0059).
publish_sandbox() { docker push -q "localhost:5000/gtmworks-sandbox:$1" > /dev/null && docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "localhost:5000/gtmworks-sandbox:$1" | grep -m 1 '^localhost:5000/gtmworks-sandbox@'; }
# The Plan board Add-on's image, built from its folder as a source install builds it and pushed under the catalogue's
# version, named by tag and digest as the release workflow pins the published one (#1546).
publish_plan_board() {
  local version
  version=$(node --input-type=module -e "const {catalogueAddon}=await import('./lib/addons.mjs'); console.log(catalogueAddon('plan-board')?.version ?? '')")
  [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || return 1
  docker image inspect "$(plan_board_image_tag)" > /dev/null 2>&1 || bash scripts/docker-build.sh -q -t "$(plan_board_image_tag)" addons/plan-board > /dev/null || return 1
  docker tag "$(plan_board_image_tag)" "localhost:5000/gtmworks-plan-board:$version" || return 1
  docker push -q "localhost:5000/gtmworks-plan-board:$version" > /dev/null || return 1
  docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' "localhost:5000/gtmworks-plan-board:$version" \
    | sed -n "s#^localhost:5000/gtmworks-plan-board@#localhost:5000/gtmworks-plan-board:$version@#p" | head -n 1
}
# A main build's Plan board Add-on (#3410): the image publish_plan_board pushed, marked as the main build of the commit $1
# (PLAN_BOARD_BUILD, addons/plan-board/Dockerfile) and pushed as main, so release files that pin it differ from the
# release's own in that digest alone. Prints it by tag and digest; publish_releases runs first.
publish_plan_board_main() {
  docker build -q -t localhost:5000/gtmworks-plan-board:main - > /dev/null <<DOCKERFILE || return 1
FROM $plan_board
ENV PLAN_BOARD_BUILD="main $1"
DOCKERFILE
  docker push -q localhost:5000/gtmworks-plan-board:main > /dev/null || return 1
  docker image inspect --format '{{range .RepoDigests}}{{println .}}{{end}}' localhost:5000/gtmworks-plan-board:main \
    | sed -n 's#^localhost:5000/gtmworks-plan-board@#localhost:5000/gtmworks-plan-board:main@#p' | head -n 1
}
# The fixed commits of main the release areas update from, each named once (#423). The release before the Engines (spec
# #378, C1): the update and previous-archive areas. The release before the work sandbox, the commit spec #389's branch
# last merged (#472): the sandbox-update and staged-update areas. Not origin/main or a pull request's base: once a spec
# merges, main has its shape, and the proof would update this release's own shape to itself.
previous_release_commit=8f47abe1761548a45de72937fac443a4bdea3eb6
before_sandbox_release_commit=a404785204c76ddf27ae8ea97c7c9b5b4ae73304
# The fixed commit an area updates from, or nothing for an area that builds no earlier release: CI keys the image it
# keeps on it (.github/workflows/ci.yml, the install job).
area_release_commit() {
  case "$1" in
    update | previous-archive) printf '%s' "$previous_release_commit";;
    sandbox-update | sandbox-update-failed | staged-update | staged-update-failed) printf '%s' "$before_sandbox_release_commit";;
  esac
}
# The build arguments of a fixed commit's image, one per line: main's own CI already linted and type-checked the release
# before the work sandbox, so its build skips both.
release_build_args() {
  [[ $1 == "$before_sandbox_release_commit" ]] && printf '%s\n' --build-arg NEXT_SKIP_CHECKS=true
  true
}
# A fixed commit's Dockerfile, read on stdin, with its npm steps trusting the build CA scripts/docker-build.sh hands over
# (#3641), as this checkout's Dockerfile does: those releases' Dockerfiles take none, so a cloud session, whose network
# re-signs every TLS connection, could not build them. Their commits are fixed, so the rewrite is the lane's, not theirs.
release_dockerfile_with_ca() {
  sed -E 's#^RUN (npm (ci|run build)( |$))#RUN --mount=type=secret,id=build-ca if [ -f /run/secrets/build-ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/build-ca SSL_CERT_FILE=/run/secrets/build-ca; fi; \1#'
}
# A fixed commit's image, built from its checkout ($3) and tagged $2. Its image is the same on every run, so with
# GTMWORKS_RELEASE_IMAGES set (CI, a folder the Actions cache keeps per commit) the first build is saved there and every
# later run loads it instead of building it again (#423); `./ci.sh install` sets nothing and builds it. One already on the
# machine (keep_release_image, CI's step before the proof) is neither loaded nor built again. Where scripts/docker-build.sh
# hands a CA over (a cloud session), the build reads the commit's Dockerfile rewritten to trust it; CI and a release
# build the commit's own.
release_image() {
  local commit=$1 tag=$2 source=$3 kept='' args dockerfile=() rewritten='' status=0
  mapfile -t args < <(release_build_args "$commit")
  [[ -n ${GTMWORKS_RELEASE_IMAGES:-} ]] && kept="$GTMWORKS_RELEASE_IMAGES/$commit.tar"
  # A kept archive that does not load (a cut-off save) is built again, as if none were kept.
  # A fixed release's Dockerfile predates the build CA (#562), and a cloud session's direct route re-signs TLS with a CA
  # it cannot trust, so its build reaches every host through the session's proxy, the hosts NO_PROXY lists too (#3640).
  if ! docker image inspect "gtmworks-release:$commit" > /dev/null 2>&1 && ! { [[ -n $kept && -f $kept ]] && docker load -q -i "$kept" > /dev/null; }; then
    if [[ -n ${NODE_EXTRA_CA_CERTS:-} && -f $NODE_EXTRA_CA_CERTS ]]; then
      rewritten=$(mktemp -d)
      dockerfile=(-f "$rewritten/Dockerfile")
      release_dockerfile_with_ca < "$source/Dockerfile" > "$rewritten/Dockerfile" || status=1
    fi
    (( status != 0 )) || NO_PROXY= no_proxy= bash scripts/docker-build.sh -q ${args[@]+"${args[@]}"} ${dockerfile[@]+"${dockerfile[@]}"} -t "gtmworks-release:$commit" "$source" > /dev/null || status=1
    [[ -z $rewritten ]] || rm -rf "$rewritten"
    (( status == 0 )) || return 1
    if [[ -n $kept ]]; then mkdir -p "$GTMWORKS_RELEASE_IMAGES" && docker save -o "$kept" "gtmworks-release:$commit" || return 1; fi
  fi
  docker tag "gtmworks-release:$commit" "$tag"
}
# The fixed commit's image of the area named ($1), built from a checkout of its own and saved in GTMWORKS_RELEASE_IMAGES,
# in a step of its own before the proof (CI's install job, on a cache miss, #1446): a run on main keeps that folder in
# the Actions cache straight after, so a proof that fails or is cut off at the job's limit cannot lose the build. The
# area's own release_image then finds the image on the machine. An area with no fixed release builds nothing.
keep_release_image() {
  local commit source status=0
  commit=$(area_release_commit "$1")
  [[ -n $commit ]] || return 0
  source="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/release-image-$commit"
  git cat-file -e "$commit^{commit}" 2> /dev/null || git fetch --no-tags origin "$commit" || return 1
  # A checkout an interrupted run left on a reused runner goes first.
  git worktree remove --force "$source" > /dev/null 2>&1 || true
  git worktree add --force --detach "$source" "$commit" > /dev/null || return 1
  release_image "$commit" "gtmworks-release:$commit" "$source" || status=$?
  git worktree remove --force "$source"
  return "$status"
}
# What an area that installs a fixed release left in this checkout, gone before the next one makes it again (./ci.sh install,
# all of them, on one checkout): the release's worktree under RUNNER_TEMP ($1), its install folder ($2) and its release
# files ($3), the last two through a container, as root's containers write in them.
clear_release_fixture() {
  git worktree remove --force "$RUNNER_TEMP/$1" > /dev/null 2>&1 || true
  docker run --rm -v "$RUNNER_TEMP:/temp" -v "$root:/root-folder" "$alpine_image" rm -rf "/temp/$1" "/root-folder/$2" "/root-folder/$3"
  git worktree prune
}
# The local registry a release area serves its test releases from: each area that needs one starts its own (#406).
start_registry() {
  docker rm -f install-registry > /dev/null 2>&1 || true
  docker run -d --name install-registry -p 127.0.0.1:5000:5000 "$registry_image" > /dev/null || fail 'local registry'
  for attempt in $(seq 1 30); do docker run --rm --network host "$curl_image" -sf http://127.0.0.1:5000/v2/ > /dev/null && break; sleep 1; done
}
# This release and the next as registry images and release files, from the app image this checkout built (or CI loaded
# and tagged): the update and the one-line areas each make what they need from the same steps (#406).
publish_releases() {
  # CI loads the run's one app and sandbox image (GTMWORKS_IMAGE_PREBUILT); on a fresh Docker machine an area that makes
  # its releases before it installs anything builds them from the checkout first, as a source install would.
  if [[ ${GTMWORKS_IMAGE_PREBUILT:-} != true ]]; then
    docker image inspect "$(web_image_tag)" > /dev/null 2>&1 || bash scripts/docker-build.sh -q -t "$(web_image_tag)" . > /dev/null || fail 'build this release image'
    docker image inspect gtmworks-work-sandbox:local > /dev/null 2>&1 || bash scripts/docker-build.sh -q -t gtmworks-work-sandbox:local sandbox > /dev/null || fail 'build the work sandbox image'
  fi
  docker tag "$(web_image_tag)" localhost:5000/gtmworks:0.0.0-ci || fail 'tag the built image'
  first=$(publish 0.0.0-ci) || fail 'push this release image'
  # Every release file below pins the work sandbox image too (#392); `sandbox` stays set for the area's later releases.
  # The tag a source install builds the image under, which CI also loads it under (scripts/install.sh work_sandbox_tag):
  # an area may make its releases before it installs anything.
  docker tag gtmworks-work-sandbox:local localhost:5000/gtmworks-sandbox:0.0.0-ci || fail 'tag the work sandbox image'
  sandbox=$(publish_sandbox 0.0.0-ci) || fail 'push the work sandbox image'
  # And the Plan board Add-on's image (#1546); `plan_board` stays set for the area's later releases too.
  plan_board=$(publish_plan_board) && [[ -n $plan_board ]] || fail 'push the Plan board Add-on image'
  node scripts/release-assets.mjs "$first" release-first "$sandbox" "$plan_board" || fail 'this release files'
  docker build -q -t localhost:5000/gtmworks:0.0.1-ci - > /dev/null <<'DOCKERFILE' || fail 'build the next release image'
FROM localhost:5000/gtmworks:0.0.0-ci
RUN echo 'create table gtmworks_install.release_update_probe(id integer);' > /app/install/supabase/migrations/99999999999998_release_update_probe.sql
DOCKERFILE
  next=$(publish 0.0.1-ci) || fail 'push the next release image'
  node scripts/release-assets.mjs "$next" release-next "$sandbox" "$plan_board" || fail 'next release files'
}
# A release whose work sandbox does not start, as release-broken-sandbox files: this release with a sandbox image that
# exits at once (broken_sandbox). The staged-update and sandbox-rollback areas update to it (#504); publish_releases runs
# first.
publish_broken_sandbox_release() {
  docker build -q -t localhost:5000/gtmworks-sandbox:0.0.3-broken - > /dev/null <<DOCKERFILE || fail 'build a work sandbox image that does not start'
FROM $sandbox
ENTRYPOINT ["sh","-c","echo this work sandbox does not start >&2; exit 1"]
DOCKERFILE
  broken_sandbox=$(publish_sandbox 0.0.3-broken) || fail 'push the work sandbox image that does not start'
  ( cd "$root" && node scripts/release-assets.mjs "$first" release-broken-sandbox "$broken_sandbox" "$plan_board" ) || fail 'the release files whose work sandbox does not start'
}
# A release whose Engine does not start, as release-broken-engine files: this release with an Engine image whose Hermes
# makes the data its own first, as a newer one does at its first start (#4864), and then stops. The staged-update area updates the release before the work sandbox to it, and the update area the release
# before the Engines (#502); publish_releases runs first.
publish_broken_engine_release() {
  docker image inspect "$alpine_image" > /dev/null 2>&1 || docker pull -q "$alpine_image" > /dev/null || fail 'pull the image the Engine that does not start is made of'
  docker build -q -t gtmworks-engine-broken:0.0.4 - > /dev/null <<DOCKERFILE || fail 'build an Engine image that does not start'
FROM $alpine_image
RUN printf '%s\\n' '#!/bin/sh' 'for file in /opt/data/state.db /opt/data/profiles/*/state.db; do [ ! -f "\$file" ] || echo newer > "\$file"; done' 'echo newer > /opt/data/made-by-the-next-release' 'exit 1' > /usr/bin/hermes && chmod 755 /usr/bin/hermes
DOCKERFILE
  docker build -q -t localhost:5000/gtmworks:0.0.4-broken-engine - > /dev/null <<'DOCKERFILE' || fail 'build the release whose Engine does not start'
FROM localhost:5000/gtmworks:0.0.0-ci
RUN sed -i '0,/^\( *image:\).*/s//\1 gtmworks-engine-broken:0.0.4/' /app/install/scripts/engine-template.yml
DOCKERFILE
  broken_engine=$(publish 0.0.4-broken-engine) || fail 'push the release whose Engine does not start'
  ( cd "$root" && node scripts/release-assets.mjs "$broken_engine" release-broken-engine "$sandbox" "$plan_board" ) || fail 'the release files whose Engine does not start'
}
# A release whose Engine is the real pinned Hermes and never comes up (#4864), as release-failed-hermes files: it opens every
# store of the Engine's data, which makes each its own release's, adds a session to it, and stops. The release-update area
# updates the published release to it first.
publish_failed_hermes_release() {
  local hermes
  hermes=$(sed -n 's/^    image: \(nousresearch[^ ]*\)$/\1/p' "$root/scripts/engine-template.yml" | head -n 1)
  [[ -n $hermes ]] || fail 'the pinned Engine image'
  docker image inspect "$hermes" > /dev/null 2>&1 || docker pull -q "$hermes" > /dev/null || fail 'pull the pinned Engine image'
  local folder; folder=$(mktemp -d)
  cat > "$folder/hermes" <<'SCRIPT'
#!/bin/sh
/opt/hermes/.venv/bin/python - <<'PYTHON'
import sys
sys.path.insert(0, "/opt/hermes")
from pathlib import Path
from persistence.conversation.sessions import NewSession
from persistence_assembly import open_persistence, profile_scope
for store in [Path("/opt/data/state.db"), *Path("/opt/data/profiles").glob("*/state.db")]:
    if store.is_file():
        held = open_persistence(profile_scope(home=store.parent))
        held.sessions.create(NewSession(session_id="made-by-the-next-release", source="cli"))
        held.close()
        print("the next release opened", store, flush=True)
PYTHON
exit 1
SCRIPT
  printf 'FROM %s\nCOPY --chmod=755 hermes /opt/hermes/bin/hermes\n' "$hermes" > "$folder/Dockerfile"
  docker build -q -t gtmworks-engine-failed-hermes:0.0.5 "$folder" > /dev/null || fail 'build a Hermes that opens the data and does not come up'
  rm -rf "$folder"
  docker build -q -t localhost:5000/gtmworks:0.0.5-failed-hermes - > /dev/null <<'DOCKERFILE' || fail 'build the release whose Hermes does not come up'
FROM localhost:5000/gtmworks:0.0.0-ci
RUN sed -i '0,/^\( *image:\).*/s//\1 gtmworks-engine-failed-hermes:0.0.5/' /app/install/scripts/engine-template.yml
DOCKERFILE
  failed_hermes=$(publish 0.0.5-failed-hermes) || fail 'push the release whose Hermes does not come up'
  ( cd "$root" && node scripts/release-assets.mjs "$failed_hermes" release-failed-hermes "$sandbox" "$plan_board" ) || fail 'the release files whose Hermes does not come up'
}
# Every file of an install belongs to the user who ran it. Only a Docker whose `--user $(id -u)` is that same user can show
# it: ./ci.sh install, whose Docker machine sits inside rootless Docker, sets INSTALL_LANE_FOREIGN_OWNER and the check is
# left to CI.
owned_by_others() {
  if [[ -n ${INSTALL_LANE_FOREIGN_OWNER:-} ]]; then echo "file owners not checked here (INSTALL_LANE_FOREIGN_OWNER)" >&2; return 0; fi
  # A mounted work disk (#507) is a filesystem of its own, whose files (its root, at fs/, included) are the Company's
  # sandbox user's: not looked into.
  find "$1" -xdev ! -user "$(id -u)" ! -path '*/.work-disks/*/fs'
}
web_image() { docker inspect -f '{{.Image}}' "$(compose ps -q web)"; }
# The public half of the key an Engine dials its Company's sandbox with (#393): read from the Engine's own data volume in a
# throwaway container of the sandbox image, as root because the key belongs to the Engine's user (uid 10000).
sandbox_public_of() { docker run --rm --user 0 --entrypoint sh -v "$1:/data:ro" "$(cat .work-sandbox-image)" -ec 'ssh-keygen -y -f /data/ssh/id_ed25519'; }
# One Engine's own work network, derived from its container name, and its sandbox name.
work_network_of() { printf '%s' "$1" | sed 's/^gtmworks-engine-/gtmworks-work-/'; }
sandbox_of() { printf '%s' "$1" | sed 's/^gtmworks-engine-/gtmworks-sandbox-/'; }
probe() {
  for path in /api/health /sign-in; do
    status=$(docker run --rm --network host "$curl_image" -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:3000$path") || fail "$path request ($1)"
    echo "http://127.0.0.1:3000$path $status"
    [[ $status == 200 ]] || fail "$path returned HTTP $status $1 (expected 200)"
  done
}
# Every Engine, work sandbox and helper of the install, a line each: its name, its container's id and when it last started
# (#4490). Two reads that are the same say none was made or started again between them.
agents_containers() {
  local folder name slug
  for folder in .engines/*/; do
    name=$(engine_value "$folder" NAME); slug=${name#gtmworks-engine-}
    docker inspect -f '{{.Name}} {{.Id}} {{.State.StartedAt}}' "$name" "gtmworks-sandbox-$slug" "gtmworks-exit-$slug" "gtmworks-screen-driver-$slug" || return 1
  done
}
# What first happened to the install's worker since the time given (#4490): `create` when the app's own start made the new
# one while the old still ran, `die` when it was stopped before that, nothing when it was left alone.
worker_first_event() {
  sleep 1
  kill "$worker_events_pid" 2> /dev/null || true
  head -n 1 "$RUNNER_TEMP/worker-events"
}
# Followed as they happen: Docker keeps only its last few hundred events, and the health checks of Engines that start fill
# them before an update ends (#4864).
watch_worker_events() {
  docker events --filter type=container --filter label=com.docker.compose.project=gtmworks-install \
    --filter label=com.docker.compose.service=worker --filter event=create --filter event=die --format '{{.Action}}' > "$RUNNER_TEMP/worker-events" &
  worker_events_pid=$!
  sleep 1
}
# A published release installed from its own files in $1. Its installer is what was published and cannot be mended: one from
# before #983 (v0.3.0) does not repeat migrations that Postgres rolled back on a deadlock with its own worker, but ends
# saying "run the install command again" (#5445). So the proof does what that Owner is told, five runs in all as the
# installers since do by themselves, and only then: any other failure, or a deadlock an installer that repeats them
# could not get past, fails the install at once.
install_published() {
  local log="$RUNNER_TEMP/published-install.log" run status
  for run in 1 2 3 4 5; do
    sh "$1/install.sh" 2>&1 | tee "$log"
    status=${PIPESTATUS[0]}
    [[ $status != 0 ]] || return 0
    if grep -q 'deadlock detected' "$1/install.sh" || ! grep -q 'ERROR:  deadlock detected' "$log" \
      || ! grep -q 'cutover migrations did not apply: run the install command again' "$log"; then return "$status"; fi
    [[ $run == 5 ]] || echo "The published installer's cutover met a deadlock: running the install command again, as it says (run $((run + 1)) of 5)."
  done
  return "$status"
}
# One Engine's Company's exit (#394), derived from the Engine's container name as its sandbox is.
exit_of() { printf '%s' "$1" | sed 's/^gtmworks-engine-/gtmworks-exit-/'; }
# Whether a container publishes a port on the host (#540): true for any real binding, in its running ports or in the ones
# it asked for, never for a port it only exposes; Docker 29 lists that one with a null binding where Docker 28 listed
# none, so a count of its ports is no answer. A container it cannot read counts as publishing, so a check fails closed.
publishes_host_port() {
  local bindings
  bindings=$(docker inspect -f '{{json .NetworkSettings.Ports}} {{json .HostConfig.PortBindings}}' "$1") || return 0
  [[ $bindings == *'"HostPort"'* ]]
}
# Whether an Engine holds the release's managed configuration (ADR 0018, #871): the release's own file, mounted read-only,
# from which Hermes reads the work sandbox's terminal backend and the tools no Agent gets, whatever a profile or the
# Owner's Hermes dashboard wrote. The file is the one beside the template in scripts/ (or the one named second). And its
# managed environment (#893), which holds the file tools' write root: the Engine refuses to save it into any profile.
engine_pinned() {
  [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/hermes/config.yaml"}}{{.RW}}{{end}}{{end}}' "$1") == false ]] || return 1
  docker exec "$1" cat /etc/hermes/config.yaml | cmp -s - "${2:-scripts/engine-managed.yml}" || return 1
  [[ $(docker inspect -f '{{range .Mounts}}{{if eq .Destination "/etc/hermes/.env"}}{{.RW}}{{end}}{{end}}' "$1") == false ]] || return 1
  docker exec "$1" cat /etc/hermes/.env | cmp -s - scripts/engine-managed.env || return 1
  docker exec -u hermes -e HERMES_HOME=/opt/data "$1" /opt/hermes/.venv/bin/python -c 'import sys
from hermes_cli.config import env_write_refusal
sys.exit(0 if env_write_refusal("HERMES_WRITE_SAFE_ROOT", "set") else 1)' || return 1
  docker exec -u hermes -e HERMES_HOME=/opt/data "$1" /opt/hermes/.venv/bin/python -c 'import sys
from hermes_cli.config import load_config
config = load_config()
sys.exit(0 if config["terminal"]["backend"] == "ssh" and set(sys.argv[1:]) <= set(config["agent"]["disabled_toolsets"]) else 1)' \
    tts project desktop_ui catalog onboarding
}
# Every address a container has, on every network it joins, comma-separated.
addresses_of() { docker inspect -f '{{range .NetworkSettings.Networks}}{{println .IPAddress}}{{end}}' "$1" | grep . | paste -sd, -; }
# The sandbox exit proof (scripts/check-install-sandbox-exit.mjs) run inside a Company's sandbox the way an Agent's
# command runs there: over the Engine's own ssh login, with the Engine's key and the host key its known_hosts pins, so the
# environment it sees is the one every session of that Engine gets. The one argument is the proof's base64 JSON.
sandbox_exit_probe() {
  docker exec -i -u hermes "$1" ssh -i /opt/data/ssh/id_ed25519 -o BatchMode=yes -o StrictHostKeyChecking=yes \
    -o UserKnownHostsFile=/opt/data/.ssh/known_hosts -o LogLevel=ERROR -p 2222 pn@sandbox \
    node --input-type=module - "$2" < scripts/check-install-sandbox-exit.mjs
}
# The install's default RAM and CPU for one sandbox, read from the one place they are set, the sandbox service of
# scripts/engine-template.yml (#400): `sandbox_default mem_limit` prints its memory (as Compose reads it, e.g. 2g) and
# `sandbox_default cpus` its CPUs. sandbox_memory_bytes and sandbox_nano_cpus give the values `docker inspect` reports.
sandbox_default() { sed -n "/^  sandbox:$/,/^  [a-z]/s/^    $1: \${SANDBOX_[A-Z]*:-\(.*\)}$/\1/p" scripts/engine-template.yml; }
sandbox_memory_bytes() {
  memory=$(sandbox_default mem_limit)
  case $memory in
    *g) echo $(( ${memory%g} * 1073741824 ));;
    *m) echo $(( ${memory%m} * 1048576 ));;
    *) return 1;;
  esac
}
sandbox_nano_cpus() { awk -v cpus="$(sandbox_default cpus)" 'BEGIN { printf "%d\n", cpus * 1000000000 }'; }

# One run of the updater on this source checkout (the proxy area's Plan board install, and the pair handoff proof's
# first setup, #3502). The updater runs on an install the one line made, whose installer sits at its top
# (scripts/get.sh in_install and run_installer). This checkout keeps it in scripts/, which finds the checkout from its
# own path, so a stand-in there hands the updater's steps to it unchanged for this one run.
run_updater_once() {
  printf '%s\n' '#!/bin/sh' 'exec sh scripts/install.sh "$@"' > install.sh
  HOME="$RUNNER_TEMP/updater-home" sh scripts/get.sh --command --dir "$PWD" updater || { rm -f install.sh; return 1; }
  rm -f install.sh
}
