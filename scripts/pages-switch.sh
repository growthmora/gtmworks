#!/bin/sh
# The pages' switch to a new release while Agents work (#4495, ADR 0088): the app, the worker and the Plan board Add-on.
# The new app and Plan board start beside the old ones with no visitor, are checked, take over, and then receive the
# visitors. The old ones stay beside them, ready to take back, until nobody is connected to them.
#
# scripts/get.sh runs it, from the copy it takes out of the new release's image into .gtmworks-switch/, so the version that
# began a switch is the one that finishes or undoes it. The new release's installer reads it (install.sh, `update` with
# GTMWORKS_PAGES_SWITCH) and calls sw_side_by_side in place of recreating the three services.
#   sh .gtmworks-switch/pages-switch.sh begin <new release> <seen>   before the new release's files are placed
#                                       undo      back to the version before, from wherever the switch is
#                                       back      the same by a person's word, while the pages before are proven with the Agents
#                                       commit    the installer finished: the version before is kept beside the new one
#                                       watch <seconds>   goes back when the new version stops answering meanwhile
#                                       tick      the updater's look each minute: an interrupted switch is undone, a fault goes
#                                                 back, open pages are told of the version that is there to stay, and the one
#                                                 beside it is removed once nobody is connected to it
#                                       settle    the version kept beside goes now (an update of everything, Update now)
#
# Both versions are containers of the install's own Compose services: a service scaled to two holds the old container, left
# as it is, and one made from the new files (`up --no-recreate --scale`). Once the old one is removed the new one is the
# service's one container, as Compose would have made it, so every other command finds the install as it knows it. While
# both run, nothing asks for a service by its name: the gateway's file names containers (lib/pages-route.mjs), and each
# container knows its own place (lib/web-place.mjs, addons/plan-board/timers.mjs).
#
# Where it is stands in .gtmworks-switch/state, a name=value a line. Its phases, in order:
#   placed       the files from before are kept; the new release's may be on disk, its migrations applied
#   preparing    the new containers start and are checked in private; no visitor, Turn or timer is theirs
#   taking       the new app asks the old one for what it holds (lib/takeover.mjs)
#   routing      the visitors move to the new version
#   worker       the old worker ends its pass and stops, then the new one starts
#   timers       the old Plan board lets go of its timers, then the new one takes them
#   switched     everything is the new version's; the installer makes its last checks
#   kept         the switch is done; the version before is kept beside it
#   retiring     nobody was connected to the version before for two minutes: it is being removed
#   undoing      going back; the database keeps what was written since, as its changes are staged (ADR 0023)
#   undone       the version before serves again; pages opened on the new one use it until they load themselves
# A run that finds any phase before `kept` undoes the switch; `retiring` and `undoing` are done again from their start.

sw_dir=.gtmworks-switch
sw_state=$sw_dir/state
sw_helper=/app/scripts/pages-switch.mjs
sw_web_place=/place/web
sw_board_place=/place/plan-board
# How long the session of a check lasts, in seconds, in its row and in its cookie (lib/pages-check.mjs sessionSeconds), and the
# age up to which the next try uses it again: the app's auth client takes it for spent 90 seconds before its end, and a try that
# begins with it is left what twenty take that each wait one page's whole limit, 15 seconds, and the second after it (#5896).
sw_lasts=600
sw_fresh=$((sw_lasts - 90 - 20 * 16))
sw_say() { printf '%s\n' "$*"; }
sw_get() { sed -n "s/^$1=//p" "$sw_state" 2> /dev/null | tail -n 1; }
sw_set() {
  { grep -v "^$1=" "$sw_state" 2> /dev/null || true; printf '%s=%s\n' "$1" "$2"; } > "$sw_state.next" && mv -f "$sw_state.next" "$sw_state"
}
sw_phase() { sw_set phase "$1"; }

# The containers of one service of the install, by name; $2 is `running` for those that run.
sw_containers() {
  set -- "$1" "${2:+--filter status=running}"
  # shellcheck disable=SC2086 # the filter is two words, or none
  docker ps -a --filter label=com.docker.compose.project=gtmworks-install --filter "label=com.docker.compose.service=$1" $2 --format '{{.Names}}'
}
sw_runs() { [ -n "$1" ] && [ "$(docker inspect -f '{{.State.Status}}' "$1" 2> /dev/null)" = running ]; }
sw_exists() { [ -n "$1" ] && docker inspect -f '{{.Id}}' "$1" > /dev/null 2>&1; }
sw_remove() { ! sw_exists "$1" || { docker stop -t 30 "$1" > /dev/null 2>&1 || true; docker rm -f "$1" > /dev/null; }; }

# What a web process answers: its phase, or the outcome of a takeover.
sw_ask() { docker exec "$1" node "$sw_helper" ask "$2" 2> /dev/null; }
# The build a container says it is: one name in a build's own letters (lib/pages-route.mjs), or it is not known. The state
# holds a value a line, and what is read from there is run, so nothing a container says is written down as it came.
sw_build() {
  sd_build=$(docker exec "$1" node "$sw_helper" build 2> /dev/null) || return 1
  case "$sd_build" in ''|*[!A-Za-z0-9_-]*) return 1;; esac
  printf '%s\n' "$sd_build"
}
sw_word() { sed -n "s/.*\"$1\":\"\([a-z]*\)\".*/\1/p" | head -n 1; }
# <new holder> asks <the one that holds> for what it holds: took, holds (it had it already), busy, or what stopped it.
sw_take() { sw_ask "$1" "{\"ask\":\"take\",\"from\":\"http://$2:3000\",\"me\":\"http://$1:3000\"}" | sw_word outcome; }
sw_holding() { sw_ask "$1" '{"ask":"state"}' | sw_word phase; }
# How many connections a container's web server holds; unread is never none.
sw_open() {
  so_count=$(docker exec "$1" node "$sw_helper" open 2> /dev/null) || so_count=
  case "$so_count" in ''|*[!0-9]*) echo unread;; *) echo "$so_count";; esac
}
# A file a container reads its place from, before its first start or while it runs. Any user of the container may write it.
sw_place() {
  printf '%s' "$3" > "$sw_dir/place" && chmod 666 "$sw_dir/place" && docker cp "$sw_dir/place" "$1:$2" > /dev/null 2>&1 && rm -f "$sw_dir/place"
}

# The gateway's file for what $1 says, drawn by the new release into $2.
sw_draw() { docker run --rm -i --entrypoint node "$(sw_get new_release)" "$sw_helper" route "$1" < "$sw_dir/previous/scripts/install-nginx.conf" > "$2" && [ -s "$2" ]; }
# The gateway's file, written over in place, as the gateway mounts it by its inode, checked, and read again. A file nginx
# refuses is taken out again and nothing is reloaded. $1 is `base`, `drawn` for the one drawn before, or what to draw.
sw_route() {
  cp scripts/install-nginx.conf "$sw_dir/route.before" || return 1
  case "$1" in
    base) cp "$sw_dir/previous/scripts/install-nginx.conf" "$sw_dir/route" || return 1;;
    drawn) mv -f "$sw_dir/route.drawn" "$sw_dir/route" || return 1;;
    *) sw_draw "$1" "$sw_dir/route" || return 1;;
  esac
  [ -s "$sw_dir/route" ] && cat "$sw_dir/route" > scripts/install-nginx.conf || return 1
  if compose exec -T gateway nginx -t > "$sw_dir/gateway.log" 2>&1 < /dev/null && compose exec -T gateway nginx -s reload >> "$sw_dir/gateway.log" 2>&1 < /dev/null; then return 0; fi
  cat "$sw_dir/route.before" > scripts/install-nginx.conf
  sw_say "The gateway did not take the route: $(tail -n 1 "$sw_dir/gateway.log")" >&2
  return 1
}
sw_route_one() { sw_route "{\"serving\":\"$1\"}"; }
# <serving> <kept beside it> <the kept one's build>
sw_two() { printf '{"serving":"%s","kept":"%s","keptBuild":"%s"}' "$1" "$2" "$3"; }
# The web process $1 is not served any more, as the gateway's route says since: the live reads and sockets that reached it
# after the takeover, which it passes on to the one that holds, are ended, and their pages open them again there
# (lib/passed-on.mjs, #5906). They would keep it running for as long as their pages are open. Said again at each look while it
# is kept, for what an old worker of the gateway still sends there. One of a release from before #5906 knows no such word.
sw_routed() { ! sw_runs "$1" || sw_ask "$1" '{"ask":"routed"}' > /dev/null || true; }
sw_route_two() { sw_route "$(sw_two "$1" "$2" "$3")"; }

# The files a switch replaces, as they are now, and as they were.
sw_files='docker-compose.install.yml install.sh gtmworks.sh .install-release .gtmworks-version .work-sandbox-image .engines/.release'
sw_keep_files() {
  rm -rf "$sw_dir/previous" && mkdir -p "$sw_dir/previous/.engines" "$sw_dir/previous/supabase" || return 1
  for sk_file in $sw_files; do [ ! -f "$sk_file" ] || cp -p "$sk_file" "$sw_dir/previous/$sk_file" || return 1; done
  cp -Rp scripts lib "$sw_dir/previous/" && cp -Rp supabase/migrations "$sw_dir/previous/supabase/"
}
sw_files_back() {
  sf_from=$sw_dir/previous
  [ -s "$sf_from/install.sh" ] && [ -s "$sf_from/docker-compose.install.yml" ] || return 1
  # Written over in place: the database and the gateway mount some of them by their inodes. The gateway's own file is the
  # route's to write.
  cp scripts/install-nginx.conf "$sw_dir/route.now" || return 1
  cp -Rp "$sf_from/lib" "$sf_from/scripts" . && cat "$sw_dir/route.now" > scripts/install-nginx.conf || return 1
  for sf_file in supabase/migrations/*; do [ -e "$sf_from/$sf_file" ] || rm -f "$sf_file"; done
  cp -Rp "$sf_from/supabase/migrations" supabase/ || return 1
  for sf_file in $sw_files; do
    if [ -f "$sf_from/$sf_file" ]; then cp -p "$sf_from/$sf_file" "$sf_file.back" && mv -f "$sf_file.back" "$sf_file" || return 1; else rm -f "$sf_file"; fi
  done
  rm -f .gtmworks-pending
  rm -rf .gtmworks-pending.d
}

# Which plugin each Company's Engine loaded: a Company whose Agents took the new release since is not what the version
# before was proven with, so nothing goes back by itself from then on.
sw_agents() { cat .engines/*/.env 2> /dev/null | grep '^ENGINE_PLUGIN_REVISION=' | sort | cksum; }
sw_can_go_back() { sw_runs "$(sw_get old_web)" && [ "$(sw_agents)" = "$(sw_get agents)" ]; }
# How long ago a moment was, in seconds. One later than now was written while the server's clock was ahead (scripts/get.sh
# moment_in), so it is long ago, or what waits for it would wait for that day.
sw_age() { sa_age=$(( $(date +%s) - ${1:-0} )); [ "$sa_age" -ge 0 ] || sa_age=9999999999; echo "$sa_age"; }
# How long the version before is kept whoever is connected, and may take back by itself.
sw_is_new() { [ "$(sw_age "$(sw_get live)")" -lt "${GTMWORKS_SWITCH_KEEP:-600}" ]; }

sw_begin() {
  [ ! -f "$sw_state" ] || { sw_say 'A switch of the pages is not finished yet.' >&2; return 1; }
  sb_web=$(sw_containers web running)
  case "$sb_web" in ''|*'
'*) sw_say 'The running app could not be told: there is not one container of it.' >&2; return 1;; esac
  sw_keep_files || { sw_say 'The files of the version that runs could not be kept.' >&2; return 1; }
  sb_build=$(sw_build "$sb_web") || { sw_say 'The build that runs could not be read.' >&2; return 1; }
  ( umask 077; printf '%s\n' "new_release=$1" "seen=$2" "began=$(date +%s)" "agents=$(sw_agents)" \
    "old_web=$sb_web" "old_build=$sb_build" 'phase=placed' > "$sw_state.next" ) && mv -f "$sw_state.next" "$sw_state"
}

# A second container of a service from the files now on disk, made and not started; its name is printed.
sw_second() {
  ss_before=$(sw_containers "$1")
  compose up --no-start --no-deps --no-recreate --scale "$1=2" "$1" > "$sw_dir/$1.log" 2>&1 < /dev/null || { cat "$sw_dir/$1.log" >&2; return 1; }
  ss_new=$(sw_containers "$1" | grep -Fvx "$ss_before") || return 1
  [ "$(printf '%s\n' "$ss_new" | wc -l)" -eq 1 ] && printf '%s\n' "$ss_new"
}
sw_healthy() {
  sh_tries=$2
  until [ "$(docker inspect -f '{{.State.Status}} {{if .State.Health}}{{.State.Health.Status}}{{end}}' "$1" 2> /dev/null)" = 'running healthy' ]; do
    sh_tries=$((sh_tries - 1))
    [ "$sh_tries" -gt 0 ] || { docker logs --tail 40 "$1" >&2 2>&1 || true; sw_say "$1 did not become healthy." >&2; return 1; }
    sleep 1
  done
}
# The database's own hand, for the check's session alone: its row is Auth's, which no other role of ours writes.
sw_sql() { compose exec -T db psql -X -q -U supabase_admin -d postgres -At -v ON_ERROR_STOP=1; }
# The session the checks are signed in with: one Administrator of the install's, of a Company that has the Plan board on when
# any has. It is made for the checks, ends after ten minutes whatever happens, and is deleted as the switch ends. $1 is the
# release whose image signs its cookie when no switch is under way (scripts/get.sh warm_probed, #4544).
sw_sign() {
  sp_session=$(cat /proc/sys/kernel/random/uuid) sp_at=$(date +%s)
  sp_who=$(sw_sql <<SQL
insert into auth.sessions(id,user_id,created_at,updated_at,aal,not_after)
 select '$sp_session',m.person_id,now(),now(),'aal2',now()+interval '$sw_lasts seconds' from public.members m join auth.users u on u.id=m.person_id
 where m.role='owner' and m.removed_at is null and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
 order by exists(select 1 from public.company_addons a where a.company_id=m.company_id and a.addon='plan-board' and a.turned_on) desc,m.person_id limit 1;
select s.user_id||' '||c.slug||' '||coalesce((select a.turned_on from public.company_addons a where a.company_id=c.id and a.addon='plan-board'),false)||' '||c.id
 from auth.sessions s join public.members m on m.person_id=s.user_id and m.role='owner' and m.removed_at is null join public.companies c on c.id=m.company_id
 where s.id='$sp_session' order by exists(select 1 from public.company_addons a where a.company_id=c.id and a.addon='plan-board' and a.turned_on) desc limit 1;
SQL
  ) || { sw_say 'The new version could not be checked: the database opened no session for it.' >&2; return 1; }
  read -r sp_person sp_slug sp_board sp_company <<WHO
$sp_who
WHO
  # The board's own container is checked with its app where this install runs one.
  if [ "$sp_board" = true ] && [ -z "$(sw_containers plan-board running)" ]; then sw_say 'A Company has the Plan board on, and it does not run.' >&2; return 1; fi
  sp_cookie=
  [ -z "$sp_person" ] || sp_cookie=$(grep -v '^GTMWORKS_BACKUP_STORE' .env.install | docker run --rm --env-file /dev/stdin --entrypoint node "${1:-$(sw_get new_release)}" "$sw_helper" session "{\"session\":\"$sp_session\",\"person\":\"$sp_person\"}") || return 1
}
sw_unsign() {
  sp_signed=
  [ -n "${sp_session:-}" ] || return 0
  printf "delete from auth.sessions where id='%s';\n" "$sp_session" | sw_sql > /dev/null 2>&1 || true
  sp_session=
}
# A session to check with: the one there is while it is fresh, or a new one. $1 as sw_sign takes it.
sw_signed() {
  [ -z "${sp_signed:-}" ] || [ $(( $(date +%s) - sp_at )) -gt "$sw_fresh" ] || return 0
  sw_unsign
  sw_sign "${1:-}" || return 1
  sp_signed=yes
}
# One address checked as a signed-in person finds it: their Company's page, drawn by the build named, and the Plan board
# behind its gate (lib/pages-check.mjs), $3 times over. The session of the check before does while it is fresh: people are
# already being let in at the second, and each thing started on this machine then is time they wait. One that is no longer
# fresh is replaced between two tries, so a slow machine is no fault of the version's.
sw_probe() {
  sw_signed || return 1
  sp_tries=${GTMWORKS_SWITCH_PROBE_TRIES:-20} sp_passed=1
  while [ "$sp_tries" -gt 0 ]; do
    # A sign-in that fails here is a try that failed. Only the version that does not hold yet is asked how it takes a message.
    if sw_signed; then
      [ "${4:-}" = private ] && sp_ask=$sp_company || sp_ask=
      if sp_found=$(printf '%s' "$sp_cookie" | docker exec -i "$(sw_get new_web)" node "$sw_helper" check "{\"origin\":\"$1\",\"build\":\"$2\",\"slug\":\"$sp_slug\",\"board\":${sp_board:-false},\"rounds\":$3,\"company\":\"$sp_ask\"}" 2> /dev/null); then sp_passed=0; break; fi
    fi
    sp_tries=$((sp_tries - 1))
    [ "$sp_tries" -eq 0 ] || sleep 1
  done
  [ "$sp_passed" -eq 0 ] || sw_say "The new version did not pass its check: ${sp_found:-it did not answer}." >&2
  return "$sp_passed"
}
# The Plan board container $1 told to own its timers or to stand by with them ($2), and waited for: an owner lets go once the
# passes under way have ended.
sw_timers() {
  sw_place "$1" "$sw_board_place" "timers=$2
" && docker kill -s USR2 "$1" > /dev/null || return 1
  [ "$2" = standby ] && st_word=standby || st_word=held
  st_tries=${GTMWORKS_SWITCH_TIMERS_WAIT:-120}
  until [ "$(docker exec "$1" cat "$sw_board_place.now" 2> /dev/null)" = "$st_word" ]; do
    st_tries=$((st_tries - 1))
    [ "$st_tries" -gt 0 ] || { sw_say "The Plan board's timers of $1 are not $st_word." >&2; return 1; }
    sleep 1
  done
}
# The Plan board that serves, by its version and image, on the row the Add-ons page reads (install.sh addons_again).
sw_board_recorded() {
  sv_version=$(docker exec "$1" node -p "const v=require('./package.json').version, b=process.env.PLAN_BOARD_BUILD; b ? v + ' (' + b + ')' : v" 2> /dev/null) || return 0
  printf '%s\n' "update public.install_addons set version=:'version', pinned=:'pinned' where addon='plan-board';" \
    | compose exec -T db psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 -v "version=$sv_version" -v "pinned=$(docker inspect -f '{{.Config.Image}}' "$1")" > /dev/null 2>&1 || true
}
# The worker of the files on disk in place of another: Compose stops the one that runs, waits for its passes to end, and
# only then starts its own. A pass is given ten minutes, where any other update gives it ten seconds: jobs wait meanwhile.
sw_worker() {
  compose up -d --no-deps --timeout 600 worker > "$sw_dir/worker.log" 2>&1 < /dev/null || { cat "$sw_dir/worker.log" >&2; return 1; }
  [ "$(sw_containers worker | grep -c .)" -eq 1 ] || { sw_say 'There is not one worker.' >&2; return 1; }
}

# The switch itself, for the installer (scripts/install.sh), after it applied the release's staged migrations. 86 is a wait:
# the old app never stood still long enough to give what it holds. Anything else but 0 is a failure; scripts/get.sh undoes both.
sw_side_by_side() {
  ss_status=0
  sw_beside || ss_status=$?
  sw_unsign
  return "$ss_status"
}
sw_beside() {
  sw_phase preparing
  so_web=$(sw_get old_web)
  so_board=$(sw_containers plan-board running | head -n 1)
  sw_set old_board "$so_board"
  sn_board=$so_board
  so_hash=$(compose --profile addons config --hash plan-board 2> /dev/null) || return 1
  if [ -n "$so_board" ] && [ "${so_hash##* }" != "$(docker inspect -f '{{index .Config.Labels "com.docker.compose.config-hash"}}' "$so_board")" ]; then
    # Each version's app reaches its own Plan board from here on, as the service's name is both containers'.
    sw_ask "$so_web" "{\"ask\":\"place\",\"planBoard\":\"http://$so_board:8080\"}" > /dev/null || { sw_say 'The running app could not be told which Plan board is its own.' >&2; return 1; }
  else so_hash=; fi
  sw_route_one "$so_web" || return 1
  if [ -n "$so_board" ] && [ -n "$so_hash" ]; then
    sn_board=$(sw_second plan-board) || { sw_say 'The new Plan board could not be made.' >&2; return 1; }
    sw_set new_board "$sn_board"
    sw_place "$sn_board" "$sw_board_place" 'timers=standby
' && docker start "$sn_board" > /dev/null && sw_healthy "$sn_board" 120 || return 1
  fi
  sn_web=$(sw_second web) || { sw_say 'The new app could not be made.' >&2; return 1; }
  sw_set new_web "$sn_web"
  sw_place "$sn_web" "$sw_web_place" "role=page
holder=http://$so_web:3000
${sn_board:+plan-board=http://$sn_board:8080
}" && docker start "$sn_web" > /dev/null && sw_healthy "$sn_web" 120 || return 1
  sn_build=$(sw_build "$sn_web") && [ "$sn_build" != "$(sw_get old_build)" ] || { sw_say 'The new build could not be told from the one that runs.' >&2; return 1; }
  sw_set new_build "$sn_build"
  sw_probe http://127.0.0.1:3000 "$sn_build" 8 private || return 1
  sw_say 'The new version answered its private checks.'
  # Drawn before anything moves: between the takeover and the route each request passes through both versions.
  sw_draw "$(sw_two "$sn_web" "$so_web" "$(sw_get old_build)")" "$sw_dir/route.drawn" || return 1
  sw_phase taking
  st_outcome=$(sw_take "$sn_web" "$so_web")
  case "$st_outcome" in
    took|holds) ;;
    busy) sw_say 'The automatic update waits: a long write kept the running app from handing over. Nothing was switched.'; return 86;;
    *) sw_say "The new app did not take over (${st_outcome:-no answer})." >&2; return 1;;
  esac
  # From here on a visitor may have a page of the new version.
  sw_set routed yes
  sw_phase routing
  sw_route drawn || return 1
  sw_probe http://gateway:8080 "$sn_build" 1 || return 1
  sw_routed "$so_web"
  sw_phase worker
  sw_worker || return 1
  sw_phase timers
  if [ -n "$so_hash" ] && [ -n "$so_board" ]; then
    sw_timers "$so_board" standby && sw_timers "$sn_board" owner || return 1
    sw_board_recorded "$sn_board"
  fi
  sw_set live "$(date +%s)"
  sw_phase switched
  sw_say "The visitors are on the new version; the version before is kept beside it."
}

# The version before holds again. The new app gives back what it holds when it can; one that does not answer is stopped, and
# the old one sees that and takes back by itself. One that started again meanwhile starts once more, as the holder.
sw_hold_again() {
  sr_old=$1 sr_new=$2
  sw_runs "$sr_old" || { docker start "$sr_old" > /dev/null && sw_healthy "$sr_old" 120; } || return 1
  [ "$(sw_holding "$sr_old")" != holder ] || return 0
  if sw_runs "$sr_new"; then
    case "$(sw_take "$sr_old" "$sr_new")" in took|holds) return 0;; esac
    docker kill "$sr_new" > /dev/null 2>&1 || true
  fi
  for sr_try in 1 2 3 4 5 6; do [ "$(sw_holding "$sr_old")" != holder ] || return 0; sleep 1; done
  sw_place "$sr_old" "$sw_web_place" "role=owner
beside=http://$sr_new:3000
$( [ -z "$(sw_get old_board)" ] || printf 'plan-board=http://%s:8080\n' "$(sw_get old_board)")" && docker restart -t 30 "$sr_old" > /dev/null && sw_healthy "$sr_old" 120 \
    && [ "$(sw_holding "$sr_old")" = holder ]
}
sw_undo() {
  [ -f "$sw_state" ] || return 0
  su_old=$(sw_get old_web) su_new=$(sw_get new_web) su_old_board=$(sw_get old_board) su_new_board=$(sw_get new_board)
  sw_phase undoing
  # A container made just before the run was cut off, before its name was written down.
  for su_service in web plan-board; do
    [ "$su_service" = web ] && su_known=$su_old || su_known=$su_old_board
    [ -n "$su_known" ] || continue
    for su_other in $(sw_containers "$su_service"); do
      [ "$su_other" = "$su_known" ] || case "$su_service" in web) su_new=$su_other; sw_set new_web "$su_other";; *) su_new_board=$su_other; sw_set new_board "$su_other";; esac
    done
  done
  # The people first: a Plan board that is not well does not keep them on a version at fault.
  [ -z "$su_new_board" ] || sw_runs "$su_old_board" || docker start "$su_old_board" > /dev/null 2>&1 || true
  sw_hold_again "$su_old" "$su_new" || { sw_say "The version before does not hold what the pages need: run gtmworks install." >&2; return 1; }
  if [ "$(sw_get routed)" = yes ] && sw_runs "$su_new"; then sw_route_two "$su_old" "$su_new" "$(sw_get new_build)" || return 1
  else sw_route_one "$su_old" || return 1; fi
  sw_routed "$su_new"
  if [ -n "$su_new_board" ]; then
    # One that does not let go of the timers is stopped, and the database takes them back from it. The old one asks for them
    # from then on by itself, however long it takes to be well.
    ! sw_runs "$su_new_board" || sw_timers "$su_new_board" standby || docker kill "$su_new_board" > /dev/null 2>&1 || true
    sw_timers "$su_old_board" owner || true
    sw_board_recorded "$su_old_board"
  fi
  sw_files_back || { sw_say "The files of the version before could not be put back: run gtmworks install." >&2; return 1; }
  sw_worker || return 1
  sw_phase undone
  # Pages opened on the new version keep it until they are closed or load themselves: a later run tells them, and removes it.
  sw_gone || true
}
# The version that is not served any more goes once nobody is connected to it: 0 when it went.
sw_gone() {
  if [ "$(sw_get phase)" = undone ]; then sg_goes=new sg_stays=old; else sg_goes=old sg_stays=new; fi
  sg_web=$(sw_get "${sg_goes}_web") sg_board=$(sw_get "${sg_goes}_board") sg_serving=$(sw_get "${sg_stays}_web")
  # The Plan board is one container for both versions while the release did not change it.
  [ -n "$(sw_get new_board)" ] || sg_board=
  if [ "$(sw_get phase)" != retiring ] && [ "${1:-}" != now ] && sw_runs "$sg_web"; then
    # Nobody for two minutes: a page whose connection dropped opens its socket again within half a minute (app/page-open.tsx).
    sg_open=$(sw_open "$sg_web")
    sw_set open "$sg_open"
    [ "$sg_open" = 0 ] || { sw_set empty ''; return 1; }
    if [ "$(sw_get routed)" = yes ]; then
      sg_empty=$(sw_get empty)
      [ -n "$sg_empty" ] && [ "$sg_empty" -le "$(date +%s)" ] || { sg_empty=$(date +%s); sw_set empty "$sg_empty"; }
      [ "$(sw_age "$sg_empty")" -ge "${GTMWORKS_SWITCH_EMPTY:-120}" ] || return 1
    fi
  fi
  # What the app holds is the serving one's, or taking the other away would end it.
  [ "$(sw_holding "$sg_serving")" = holder ] || return 1
  [ "$(sw_get phase)" = undone ] || sw_phase retiring
  sw_route_one "$sg_serving" || return 1
  sw_remove "$sg_web" && sw_remove "$sg_board" || return 1
  sw_ask "$sg_serving" '{"ask":"settled"}' > /dev/null || return 1
  sw_route base || return 1
  rm -f "$sw_state"
  rm -rf "$sw_dir/previous"
}

sw_commit() {
  sw_phase kept
  printf '%s built=%s seen=%s began=%s live=%s\n' "$(sw_get new_release)" "${1:-}" "$(sw_get seen)" "$(sw_get began)" "$(sw_get live)" >> .gtmworks-switches
}
# The version $1, `new` or `old`, answers: its app runs, holds, and draws a page through the gateway. The database's own state
# is no reason to go back to a version that asks the same database.
sw_answers() {
  sw_runs "$(sw_get "${1}_web")" && [ "$(sw_holding "$(sw_get "${1}_web")")" = holder ] \
    && compose exec -T gateway wget -q -T 5 -O /dev/null http://127.0.0.1:8080/sign-in > /dev/null 2>&1 < /dev/null
}
sw_fault() {
  for sa_try in 1 2 3; do ! sw_answers new || return 1; [ "$sa_try" = 3 ] || sleep 2; done
  return 0
}
# 3: the new version was at fault, and the version before serves again. `sb_answers` says it was seen to answer.
sw_back_on_fault() {
  sb_answers=
  # Just after the server itself started again nothing answers yet, and that is no version's fault: the one before has not
  # run for two minutes either.
  sb_started=$(docker inspect -f '{{.State.StartedAt}}' "$(sw_get old_web)" 2> /dev/null) && sb_started=$(date -d "$sb_started" +%s 2> /dev/null) || sb_started=0
  [ "$(sw_age "$sb_started")" -ge 120 ] || return 0
  sw_fault || { sb_answers=yes; return 0; }
  if [ -z "${1:-}" ] || ! sw_can_go_back; then
    # The switch is long done, or a Company's Agents have moved on, so the version before only stands in: it held again when
    # the new app stopped, and the new one takes over once more now that Docker started it.
    case "$(sw_take "$(sw_get new_web)" "$(sw_get old_web)")" in took|holds) return 0;; esac
    sw_say 'The new version does not answer as it should, and the version before does not take back by itself any more: see gtmworks status.' >&2
    return 0
  fi
  sw_say 'The new version stopped answering: the visitors go back to the version before.' >&2
  sw_undo || return 1
  return 3
}
# The version $1, `new` or `old`, serves for good: each web process tells its open pages of another build, which load
# themselves at a quiet moment (lib/page-open.mjs, #5814). One of a release from before #5814 knows no such word, and its pages stay.
sw_tell() {
  for st_web in "$(sw_get old_web)" "$(sw_get new_web)"; do sw_ask "$st_web" "{\"ask\":\"serves\",\"build\":\"$(sw_get "${1}_build")\"}" > /dev/null || true; done
}
sw_watch() {
  sw_until=$(( $(date +%s) + $1 ))
  while :; do
    sw_back_on_fault back || return $?
    [ "$(date +%s)" -lt "$sw_until" ] || return 0
    sleep 2
  done
}
# A person's own word, while the version before is kept beside and its pages are still proven with the Agents that run.
sw_back() {
  sw_can_go_back || { sw_say "A Company's Agents took the new version since, and the version before is not proven with them: going back takes a full update. Nothing was changed." >&2; return 1; }
  sw_undo
}
sw_tick() {
  [ -f "$sw_state" ] || return 0
  case "$(sw_get phase)" in
    kept)
      if sw_is_new; then sw_back_on_fault back || return $?; sw_routed "$(sw_get old_web)"; return 0; fi
      sw_back_on_fault
      sw_routed "$(sw_get old_web)"
      [ -z "$sb_answers" ] || sw_tell new
      ! sw_gone || sw_say 'Nobody is connected to the version before: it is removed.';;
    retiring) sw_gone;;
    undone)
      sw_routed "$(sw_get new_web)"
      ! sw_answers old || sw_tell old
      ! sw_gone || sw_say 'Nobody is connected to the version that was taken back: it is removed.';;
    *) sw_say 'A switch of the pages was cut off: it is undone.' >&2; sw_undo || return 1; return 3;;
  esac
}

# Run by scripts/get.sh from the install's folder; read by the installer, which has its own compose and lock.
case "${1:-}" in begin|undo|back|commit|watch|tick|settle)
  set -eu
  sw_file=$(cd "$(dirname "$0")" && pwd)
  cd "$sw_file/.."
  umask 077
  exec 9> .install.lock
  flock -w "${GTMWORKS_INSTALL_LOCK_WAIT:-60}" 9 || { sw_say 'Another install step holds the install lock.' >&2; exit 75; }
  compose() {
    if [ -f docker-compose.engines.yml ]; then docker compose --env-file .env.install -f docker-compose.install.yml -f docker-compose.engines.yml "$@"
    else docker compose --env-file .env.install -f docker-compose.install.yml "$@"; fi
  }
  # Each step runs where a failure is answered and not ended by `set -e`.
  sw_step=$1
  shift
  sw_status=0
  case "$sw_step" in settle) if [ -f "$sw_state" ]; then sw_gone now || sw_status=$?; fi;; *) "sw_$sw_step" "$@" || sw_status=$?;; esac
  exit "$sw_status";;
esac
