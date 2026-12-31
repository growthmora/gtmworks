import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { repository } from '../lib/repository.mjs';

// The one line (#51) and the gtmworks command it leaves (#52), run with docker and curl replaced: GitHub Releases is a
// fixture folder, and each release's install.sh is a stand-in that records what it was asked to do. install.sh itself is
// tested in tests/release.test.mjs and tests/install.test.mjs; the real install runs in CI's install job.
export const getScript=resolve('scripts/get.sh');
export const getText=readFileSync(getScript,'utf8');
export const repo=repository;
export const hex=letter=>letter.repeat(64);
export const releases={
 // A release from before #1546 (#1672): its compose file has no Plan board Add-on service, and it carries none of its migrations.
 'v1.1.0':{hex:hex('5'),addon:null,migrations:['001.sql'],addonMigrations:[]},
 'v1.2.3':{hex:hex('a'),addon:hex('1'),migrations:['001.sql'],addonMigrations:['0001_boards.sql']},
 'v1.3.0':{hex:hex('b'),addon:hex('2'),migrations:['001.sql','002.sql'],addonMigrations:['0001_boards.sql']},
 'v1.3.1':{hex:hex('d'),addon:hex('3'),migrations:['001.sql','002.sql'],addonMigrations:['0001_boards.sql']},
 'v1.3.2':{hex:hex('8'),addon:hex('6'),migrations:['001.sql','002.sql'],addonMigrations:['0001_boards.sql','0014_files.sql']},
 'v1.10.0':{hex:hex('c'),addon:hex('4'),migrations:['001.sql','002.sql','003.sql'],addonMigrations:['0001_boards.sql','0014_files.sql']},
};
export const mainHex=hex('e');
const sandboxHex=hex('9');
export const mainAddonHex=hex('7');
export const ref=tag=>`ghcr.io/${repo}:${tag.slice(1)}@sha256:${releases[tag].hex}`;
export const sandboxRef=tag=>`ghcr.io/${repo}-sandbox:${tag.slice(1)}@sha256:${releases[tag].hex}`;
export const addonRef=tag=>`ghcr.io/${repo}-plan-board:0.1.0@sha256:${releases[tag].addon}`;
export const mainRef=`ghcr.io/${repo}:main@sha256:${mainHex}`;
export const mainSandboxRef=`ghcr.io/${repo}-sandbox:main@sha256:${sandboxHex}`;
const mainAddonRef=`ghcr.io/${repo}-plan-board:0.1.0@sha256:${mainAddonHex}`;
// The Engine image a release's template pins (#3116).
export const engineRef=`nousresearch/hermes-agent:v9.9.9@sha256:${'e'.repeat(64)}`;
// The alpine helper a release's installer names (#3186), here one of its own so its download is told apart.
export const alpineRef=`alpine:3.99@sha256:${'d'.repeat(64)}`;

// Every system tool but docker, curl and the schedulers the updater is put in (#443), and date, which each machine's
// own bin shadows with its clock (#3138), so a test can take Docker away without taking sh, sed or node with it.
export const tools=mkdtempSync(join(tmpdir(),'gtmworks-get-tools-'));
process.on('exit',()=>rmSync(tools,{recursive:true,force:true}));
for(const folder of ['/usr/local/bin','/usr/bin','/bin']) {
 if(!existsSync(folder)) continue;
 for(const name of readdirSync(folder)) {
  if(/^(docker|docker-compose|curl|systemctl|crontab|loginctl)$/.test(name)||existsSync(join(tools,name))) continue;
  try { symlinkSync(join(folder,name),join(tools,name)); } catch { /* a name another folder already gave */ }
 }
}

// The stand-in takes install.sh's own lock, as install.sh does, so a run cut off leaves the lock file a real one leaves.
const installText=readFileSync('scripts/install.sh','utf8');
const lockStart=installText.indexOf('install_lock_wait=');
const lockEnd="flock -w \"$install_lock_wait\" 9; } || { echo 'Another install is running: wait for it to finish, then run this again.' >&2; exit 75; }\n";
assert.ok(lockStart>0&&installText.indexOf(lockEnd)>lockStart,'install.sh takes its lock with flock on .install.lock');
// A test that holds the lock past the wait shortens the wait with INSTALL_LOCK_WAIT, so it does not wait a minute.
const lockBlock=installText.slice(lockStart,installText.indexOf(lockEnd)+lockEnd.length).replace(/^install_lock_wait=60$/m,'install_lock_wait=${INSTALL_LOCK_WAIT:-60}');
assert.match(lockBlock,/^install_lock_wait=\$\{INSTALL_LOCK_WAIT:-60\}$/m);
// get.sh tells a release that restores the Agents' data (#349) by this pattern in its install.sh.
assert.ok(installText.includes('opt/data/*'),'install.sh restores opt/data/* entries, as get.sh looks for');
const installerTemplate=`#!/bin/sh
release_image=@REF@
sandbox_image=@SANDBOX@
# The helper the backup before a drop runs (#3186), which an automatic update downloads first (#3116).
alpine_image=@ALPINE@
# restore accepts opt/data/* (the Agents' data, #349)
# restore accepts .engines/* (each Engine's key, #385)
# restore accepts engines|engines/* (each Company's Engine data, #386)
op=\${1:-install}
# A run that met the lock held marks it, so a test's lock holder can act only after that (#1596).
[ -z "\${LOCK_REFUSED_MARK:-}" ] || trap '[ $? -ne 75 ] || : > "$LOCK_REFUSED_MARK"' EXIT
${lockBlock}[ ! -f .install-restore ] || printf 'held\\n' >> "$RESTORE_LOG"
printf '%s %s\\n' "\${release_image##*:}" "$*" >> "$INSTALLER_LOG"
case "$op" in
 backup) [ -f .install-release ] || { echo 'This install does not run it yet: run sh install.sh update first.' >&2; exit 1; }
  # A backup that stopped the install and could not start all of it again says so, as the real one does (#3098).
  [ -z "\${BACKUP_LEFT_STOPPED:-}" ] || { echo 'Not everything the backup stopped started again: run the install command again.' >&2; exit 1; }
  # The nightly backup asks for one that never stops an Agent (#4493).
  [ -z "\${GTMWORKS_BACKUP_NEVER_STOPS:-}" ] || echo 'never stops' >> "$INSTALLER_LOG"
  [ -z "\${BACKUP_FAILS:-}" ] || { echo 'The backup could not compress the archive (is the disk full?), so nothing was archived.' >&2; exit 1; }
  # A backup into the store (#5818): the real one is proved in backup-store.test.mjs and its neighbours.
  # It is made on the release that runs it, and STORE_DOWN is a store that does not answer (#5819), as a file \`down\` in the
  # fixture is, for one that goes away in the middle of a run.
  [ -n "\${2:-}" ] || {
   [ -z "\${GTMWORKS_BACKUP_NEEDED:-}" ] || echo "needs $GTMWORKS_BACKUP_NEEDED" >> "$INSTALLER_LOG"
   [ -z "\${STORE_DOWN:-}" ] && [ ! -f "$FIXTURE/down" ] || { echo "The backup store at https://s3.example.com/backups does not answer." >&2; exit 1; }
   [ -z "\${AT_BACKUP:-}" ] || sh -c "$AT_BACKUP"
   name=\${BACKUP_NAME:-gtmworks-20261222T030000Z-7.tgz}; name=\${name%.tgz}
   mkdir -p "$FIXTURE/store"; echo "$release_image" > "$FIXTURE/store/$name"
   printf '%s %s\\n' "$name" "$(date +%s)" > .gtmworks-store-backup; echo 'The backup passed its check.'; echo "Backup: $name"; exit 0; }
  # AT_BACKUP is what happens on the install while the backup copies: a Member comes back, an Agent begins working (#3079).
  [ -z "\${AT_BACKUP:-}" ] || sh -c "$AT_BACKUP"
  # BACKUP_NAME names the archive as the real installer does (gtmworks-<UTC time>Z-<pid>.tgz), for the tests that prune.
  name=\${BACKUP_NAME:-gtmworks-test.tgz}; mkdir -p "$2"; : > "$2/$name"; echo 'Copying...'; echo "Backup: $2/$name"; exit 0;;
 store) case "$2" in
   name) read -r address; echo "GTMWORKS_BACKUP_STORE=$address" >> .env.install;;
   off) sed -i '/^GTMWORKS_BACKUP_STORE/d' .env.install; rm -f .gtmworks-store-backup .gtmworks-store-nights;;
   # What a restore asks of a backup before anything changes (#5819), and the release it was made on.
   check) [ -z "\${STORE_DOWN:-}" ] && [ ! -f "$FIXTURE/down" ] || { echo "The backup store at https://s3.example.com/backups does not answer." >&2; exit 1; }
     [ -z "\${STORE_FAILS:-}" ] || { echo "The backup store holds no backup named $3" >&2; exit 1; }
     echo "Release: $(cat "$FIXTURE/store/$3" 2> /dev/null)";;
   list) echo "\${STORE_LISTS:-The store holds no backup yet.}";;
   fetch) [ -z "\${STORE_FAILS:-}" ] || { echo "The backup store holds no backup named $3" >&2; exit 1; }; mkdir -p "\${4%/*}"; : > "$4";;
  esac; exit 0;;
 # restore <name> in-place puts a backup of the store over the data that is there: the real one is proved in backup-store-in-place.test.mjs.
 restore) if [ "\${3:-}" = in-place ]; then
    [ ! -f .install-restoring ] || echo 'goes on' >> "$INSTALLER_LOG"
    rm -f .install-release; echo "$2" > .install-restoring
    [ -z "\${RESTORE_FAILS:-}" ] || { echo 'The backup store at https://s3.example.com/backups does not answer.' >&2; exit 1; }
    rm -f .install-restoring; printf '%s\\n' "$release_image" > .install-release; exit 0; fi
   [ -z "\${RESTORE_FAILS:-}" ] || exit 1; exit 0;;
 # The files written since a kept backup, saved before it is put back (#4451): the real one is proved in install-backup.test.mjs.
 save-since) [ -z "\${SAVE_FAILS:-}" ] || { echo 'tar: write error: No space left on device' >&2; exit 1; }
  echo "files written since $2" > "$3"
  [ -z "\${SAVE_THEN_AWAY:-}" ] || : > "$FIXTURE/down"
  # A folder where a restore writes its record, so that write fails after everything was stopped.
  [ -z "\${RECORD_UNWRITABLE:-}" ] || mkdir "$RECORD_UNWRITABLE"
  exit 0;;
 # Whether every Company's Agents can take the release after the pages (#4492): the real one is proved in leaves-agents.test.mjs.
 agents-follow) [ -z "\${AGENTS_FOLLOW:-}" ] || exit 0; echo "\${FOLLOW_SAYS:-it pins another Engine than gtmworks-engine-first runs.}"; exit "\${FOLLOW_STATUS:-82}";;
 # One Company's Agents updated alone (#4492): the real one is proved in company-agents-update.test.mjs. AGENTS_END is how
 # it ends, a status and what it says.
 agents) [ -z "\${AGENTS_CUT:-}" ] || kill -9 "-$(cat "$AGENTS_CUT")"
  [ -z "\${AGENTS_END:-}" ] || { echo "\${AGENTS_END#* }"; exit "\${AGENTS_END%% *}"; }
  { grep '^ENGINE_NAME=\|^ENGINE_KEY=' ".engines/$2/.env"; cat .engines/.release; } > ".engines/$2/.env.new" && mv ".engines/$2/.env.new" ".engines/$2/.env"; exit 0;;
 # Whether a copy of the database names the Companies' Engines the install has (#4493).
 same-engines) exit "\${ENGINES_DIFFER:-0}";;
 # An Add-on an Administrator asked for (#1367): its last line is the version that runs, or it fails with ADDON_FAILS's status.
 # ADDON_RACE is the image a person's update started meanwhile, after this one and failing (#3474): it pinned the row
 # to its own image and marked it failed before this run's outcome is written. ADDON_STARTED is the image this
 # installer found pinned under its lock, which it writes on the working row and prints, as the real one does.
 addon) [ -z "\${ADDON_STARTED:-}" ] || { printf 'working %s\\n' "$ADDON_STARTED" > "$ADDON_ROW"; echo "Pinned: $ADDON_STARTED"; }
  [ -z "\${ADDON_RACE:-}" ] || printf 'failed %s\\n' "$ADDON_RACE" > "$ADDON_ROW"
  [ -z "\${ADDON_FAILS:-}" ] || exit "$ADDON_FAILS"; echo 'Building...'
  echo "\${ADDON_VERSION:-0.2.0}"; exit 0;;
 # The clean-up of the downloads a newer one replaced (#3064): the real one is install.sh's, proved in install.test.mjs.
 images) rm -f .gtmworks-pulled-new; exit 0;;
 # Mounting the work disks after a restart (#507) changes no release: the real one is install.sh's.
 disks) exit 0;;
 # gtmworks status's look at the Engines changes nothing either.
 engines) exit 0;;
esac
# Only the database was copied, and something of the Agents changed since the first asking (#4493).
if [ -n "\${GTMWORKS_DATABASE_COPY:-}" ] && [ -n "\${AGENTS_CHANGED:-}" ]; then
 if [ -n "\${GTMWORKS_AUTOMATIC_UPDATE:-}" ]; then echo 'The automatic update waits: only the database was copied, and it starts the Engine again. Nothing was migrated: the next try takes the full backup.'
 else echo 'The update starts again with the full backup: only the database was copied, and it starts the Engine again. Nothing was migrated.'; fi
 exit 76
fi
[ -z "\${GTMWORKS_AGENTS_FOLLOW:-}" ] || echo 'pages alone' >> "$INSTALLER_LOG"
# The pages switch beside the ones that serve (#4495): SWITCH_END is how the installer ends then, after its migrations.
[ -z "\${GTMWORKS_PAGES_SWITCH:-}" ] || { echo 'pages switch' >> "$INSTALLER_LOG"; [ -z "\${SWITCH_END:-}" ] || { rm -f .install-release; cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"; exit "$SWITCH_END"; }; }
[ -f .env.install ] || echo "SECRET=$$" > .env.install
# A release whose image cannot be pulled fails before the record goes, as the real installer's docker pull does (#3098).
case " \${PULL_FAIL_REFS:-} " in *" $release_image "*) echo "Error response from daemon: manifest for $release_image not found" >&2; exit 1;; esac
# The record from before, which the real installer writes again when this release's Engines do not start (#583).
kept=$(cat .install-release 2> /dev/null || true)
rm -f .install-release
# An Engine that does not start after the migrations ran (#3411): an update records the release from before again, an
# install records none, and this release's files stay, as the real installer and get.sh leave them.
if [ "$release_image" = "\${ENGINE_FAIL_REF:-}" ]; then cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"; [ "$op" != update ] || [ -z "$kept" ] || printf '%s\\n' "$kept" > .install-release; echo 'The Engine gtmworks-engine-pq-learning-d2b7a0a8 did not start.' >&2; exit 1; fi
if [ "$release_image" = "\${DIE_REF:-}" ]; then cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"; kill -9 "$PPID"; kill -9 $$; fi
if [ "$release_image" = "\${LATE_FAIL_REF:-}" ]; then cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"; printf '%s\\n' "$release_image" > .install-release; echo 'setup_is_open returned 502' >&2; exit 5; fi
if [ "$op" = update ] && [ "$release_image" = "\${PUT_BACK_FAIL_REF:-}" ]; then echo 'Error: http://gateway:8080/api/health returned 503' >&2; exit 4; fi
if [ "$release_image" = "\${FAIL_REF:-}" ]; then
 [ -z "\${FAIL_AFTER_MIGRATE:-}" ] || cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"
 echo 'Applying migration: 999_failure.sql'; exit 3
fi
cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"
printf '%s\\n' "$release_image" > .install-release
echo 'gtmworks is ready: http://localhost:3000/sign-in'
`;
export const composeTemplate=`services:\n  db:\n    image: supabase/postgres:17@sha256:${'f'.repeat(64)}\n  web:\n    image: @REF@\n  worker:\n    image: @REF@\n  plan-board:\n    image: @ADDON@\nvolumes:\n  database:\n`;

const fakeDocker=`#!/bin/sh
printf '%s\\n' "$*" >> "$DOCKER_LOG"
case "$*" in
 # #3504: the held private warm-up path's fixtures: candidate container by marker file, page identity reads, real
 # local HTTP probes answered from a counter, per-container open connections, and the helper script run by this
 # checkout's own Node so routing generation and validation are the real code.
 'run -d --name gtmworks-install-warm '*) [ -z "\${WARM_START_FAIL:-}" ] || exit 1; : > "$WARM_CANDIDATE_FILE"; echo cid-warm; exit 0;;
 'rm -f gtmworks-install-warm') rm -f "$WARM_CANDIDATE_FILE"; exit 0;;
 'ps -aq --filter name=^/gtmworks-install-warm$') [ -f "$WARM_CANDIDATE_FILE" ] && echo cid-warm; exit 0;;
 'inspect --format {{.State.Running}} gtmworks-install-warm') [ -f "$WARM_CANDIDATE_FILE" ] && echo true || echo false; exit 0;;
 'inspect --format {{json .HostConfig.PortBindings}} gtmworks-install-warm') [ -z "\${WARM_PUBLIC_PORT:-}" ] || printf '{"3000":[{"HostPort":"3000"}]}\n'; [ -n "\${WARM_PUBLIC_PORT:-}" ] || echo '{}'; exit 0;;
 'inspect --format {{.Image}} id-web-running') printf '%s\n' "\${CURRENT_APP_ID:-sha256:\$MAIN_HEX}"; exit 0;;
 'inspect --format {{range .Config.Env}}{{println .}}{{end}} id-web-running') printf 'NEXT_PUBLIC_SUPABASE_URL=http://gateway:8080\nNEXT_PUBLIC_SUPABASE_ANON_KEY=anon-warm\nSUPABASE_SERVICE_ROLE_KEY=service-warm\nAPP_ORIGIN=http://localhost:3000\n'; exit 0;;
 'inspect --format {{range $k,$v := .NetworkSettings.Networks}}{{$k}}\n{{end}} id-web-running') printf 'gtmworks-install_default\n'; exit 0;;
 'inspect --format {{.Id}}|{{.State.StartedAt}} '*)
  id=\${!#}; [ -z "\${WARM_FINGERPRINT_MARKER:-}" ] || [ ! -f "$WARM_FINGERPRINT_MARKER" ] || { echo "$id|changed"; exit 0; }; echo "$id|started"; exit 0;;
 *required-server-files*) printf '%s\n' "\${WARM_OWNER_BUILD:-gowner3504}"; exit 0;;
 *0BB8*) case "$*" in *" gtmworks-install-warm "*) if [ -z "\${WARM_RETAINED_AFTER:-}" ] || [ -f "$WARM_RETAINED_AFTER" ]; then printf '%s\n' "\${WARM_RETAINED_CLIENTS:-0}"; else echo 0; fi;; *) printf '%s\n' "\${WARM_OWNER_CONNECTIONS:-0}";; esac; exit 0;;
 *update-warmup.mjs*identity*) printf '{"ok":true,"identity":"%s","role":"owner"}\n' "\${WARM_CANDIDATE_BUILD:-gcandidate3504}"; exit 0;;
 *update-warmup.mjs*route*)
  base=; for arg; do case "$arg" in *:/base.conf:ro) base=\${arg%:/base.conf:ro};; esac; done
  [ -n "\${WARM_HELPER:-}" ] && [ -n "\${REAL_NODE:-}" ] || exit 9
  exec "$REAL_NODE" "$WARM_HELPER" route "$base";;
 *update-warmup.mjs*validate*)
  base= candidatep=; for arg; do case "$arg" in *:/base.conf:ro) base=\${arg%:/base.conf:ro};; *:/pair.conf:ro) candidatep=\${arg%:/pair.conf:ro};; esac; done
  [ -n "\${WARM_HELPER:-}" ] && [ -n "\${REAL_NODE:-}" ] || exit 9
  exec "$REAL_NODE" "$WARM_HELPER" validate "$base" "$candidatep";;
 *--entrypoint*nginx*-t*) exit "\${WARM_NGINX_TEST_EXIT:-0}";;
 *gateway*nginx*-t*) exit "\${WARM_GATEWAY_TEST_EXIT:-0}";;
 *gateway*nginx*-s*reload*) if [ -n "\${WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE:-}" ] && [ -f "$WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE" ]; then rm -f "$WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE"; exit 1; fi; exit "\${WARM_GATEWAY_RELOAD_EXIT:-0}";;
 # The session an Administrator's check is signed in with (#4544), by the real sw_sign and sw_unsign: opened, its cookie made,
 # deleted. Anything else asked of the database that way is written down as it came.
 *'exec -T db psql -X -q -U supabase_admin -d postgres -At '*)
  sql=$(cat)
  case "$sql" in 'insert into auth.sessions('*) echo open >> "$DB_FILE.sessions"; [ -n "\${NO_COMPANY:-}" ] || echo 'person-1 acme true company-1';;
   'delete from auth.sessions where id='*) echo gone >> "$DB_FILE.sessions";; *) printf '%s\n' "$sql" >> "$DB_FILE.sessions";; esac; exit 0;;
 'ps -a --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=plan-board --filter status=running '*) echo gtmworks-install-plan-board-1; exit 0;;
 *'pages-switch.mjs session '*) echo the-cookie; exit 0;;
 *update-warmup-probe.mjs*)
  [ "$(cat)" = the-cookie ] || { echo 'no session was handed in'; exit 3; }
  if [ -n "\${WARM_FINGERPRINT_MARKER:-}" ] && [ -n "\${WARM_CHANGE_FINGERPRINT:-}" ]; then : > "$WARM_FINGERPRINT_MARKER"; fi
  if [ -n "\${WARM_PROBE_FAIL_FILE:-}" ] && [ -f "$WARM_PROBE_FAIL_FILE" ]; then rm -f "$WARM_PROBE_FAIL_FILE"; echo '{"ok":false,"code":"board-gate","reason":"the Add-on gate answered 503"}'; exit 3; fi
  case "$*" in
   *gateway:8080*) [ -z "\${WARM_ROUTED_FAIL:-}" ] || { [ -z "\${WARM_ROUTED_FAIL_MARKER:-}" ] || : > "$WARM_ROUTED_FAIL_MARKER"; echo '{"ok":false,"code":"board-gate","reason":"the routed pair did not verify"}'; exit 3; };;
   *) [ -z "\${WARM_PROBE_FAIL:-}" ] || { echo '{"ok":false,"code":"board-gate","reason":"the Add-on gate answered 503"}'; exit 3; };;
  esac
  echo '{"ok":true,"code":"probed","identity":"fixture"}'; exit 0;;
 # #3503: the host-side eligibility decision's reads and helper runs, answered from fixtures only in the designated tests.
 'ps -q --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=web') [ -z "\${WEB_STOPPED:-}" ] || exit 0; echo id-web-running; exit 0;;
 'ps -q --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=worker') [ -z "\${WORKER_STOPPED:-}" ] || exit 0; echo id-worker-running; exit 0;;
 'inspect --format {{.Id}}|{{.Image}}|{{.Config.Image}}|{{.State.Status}}|{{if .State.Health}}{{.State.Health.Status}}{{end}} '*)
  id=\${!#}
  case "$id" in
   id-web-running) printf 'cid-web|%s|%s|%s|%s\n' "\${CURRENT_APP_ID:-sha256:\$MAIN_HEX}" "\${CURRENT_RELEASE:-}" "\${WEB_STATUS:-running}" "\${WEB_HEALTH:-healthy}";;
   id-worker-running) printf 'cid-worker|%s|%s|%s|%s\n' "\${WORKER_IMAGE_ID:-\${CURRENT_APP_ID:-sha256:\$MAIN_HEX}}" "\${CURRENT_RELEASE:-}" "\${WORKER_STATUS:-running}" "\${WORKER_HEALTH:-}";;
   id-plan-board-running) printf 'cid-addon|%s|%s|%s|%s\n' "\${CURRENT_ADDON_ID:-sha256:\$MAIN_HEX}" "\${ADDON_CONFIG_IMAGE:-\$ADDON_REF}" "\${ADDON_STATUS:-running}" "\${ADDON_HEALTH:-healthy}";;
   *) printf 'cid-other|sha256:\$MAIN_HEX||running|healthy\n';;
  esac; exit 0;;
 'image inspect --format {{.Id}}|{{.Os}}/{{.Architecture}}|{{json .Config}} '*)
  ref=\${!#}
  case "$ref" in
   "\${CURRENT_RELEASE:-__none__}") id=\${CURRENT_APP_ID:-sha256:\$MAIN_HEX};;
   "\${TARGET_REF:-__none__}") id=\${TARGET_APP_ID:-sha256:\$TARGET_HEX};;
   "\${CURRENT_ADDON_ID:-__none__}") id=\${CURRENT_ADDON_ID:-sha256:\$MAIN_HEX};;
   "\${ADDON_REF:-__none__}") id=\${TARGET_ADDON_ID:-\${CURRENT_ADDON_ID:-sha256:\$MAIN_HEX}};;
   *) id=sha256:\$MAIN_HEX;;
  esac
  printf '%s|linux/amd64|{"Cmd":["node","scripts/web-server.mjs"],"Env":["NODE_ENV=production"],"WorkingDir":"/app","User":"node"}\n' "$id"; exit 0;;
 'run --rm --entrypoint cat '*update-artifacts.mjs) echo '// fixture artifact verifier'; exit 0;;
 'run --rm --entrypoint cat '*plan-board-image) printf '%s\n' "$ADDON_REF"; exit 0;;
 'run --rm -i --entrypoint node '*)
  cat > /dev/null
  case "$*" in
   *"\${TARGET_REF:-__none__}"*) cat "\${TARGET_ARTIFACT_FILE}";;
   *"\${CURRENT_ADDON_ID:-__none__}"*) cat "\${CURRENT_ADDON_ARTIFACT_FILE}";;
   *"\${ADDON_REF:-__none__}"*) cat "\${TARGET_ADDON_ARTIFACT_FILE}";;
   *) echo '{}';;
  esac; exit 0;;
 'run --rm -i '*node' /app/scripts/update-decision.mjs decide'*)
  cat > "\${DECISION_INPUT_LOG:-/dev/null}"
  cat "\${DECISION_FILE}"; exit "\${DECISION_EXIT:-0}";;
 'run --rm -i '*node' /app/scripts/update-decision.mjs revalidate'*)
  cat > "\${REVALIDATE_INPUT_LOG:-/dev/null}"
  cat "\${REVALIDATE_FILE}"; exit "\${REVALIDATE_EXIT:-0}";;
 'exec -T web node --input-type=module -') cat > /dev/null; cat "\${CURRENT_ARTIFACT_FILE}"; exit 0;;
 'compose version --short') [ -z "\${COMPOSE_MISSING:-}" ] || exit 1; echo "\${COMPOSE_VERSION:-2.29.1}"; exit 0;;
 info) exit "\${INFO_EXIT:-0}";;
 'ps -a --filter label=com.docker.compose.project=gtmworks-install '*) [ -z "\${PROJECT_DIRS:-}" ] || printf '%s\\n' "$PROJECT_DIRS"; exit 0;;
 # The Plan board Add-on's container (#1672), running when the test says so.
 'ps -aq --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=plan-board') [ -z "\${ADDON_CONTAINER:-}" ] || echo "$ADDON_CONTAINER"; exit 0;;
 # The Plan board Add-on's running container, its image and its health (#3429): by default the one the install's files pin,
 # healthy; ADDON_IMAGE names another, ADDON_HEALTH another health (empty for an image with none), ADDON_STOPPED none running.
 'ps -q --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=plan-board') [ -n "\${ADDON_STOPPED:-}" ] || echo id-plan-board-running; exit 0;;
 'inspect --format {{.Config.Image}} {{if .State.Health}}{{.State.Health.Status}}{{end}} id-plan-board-running')
  if [ -n "\${ADDON_IMAGE:-}" ]; then image=$ADDON_IMAGE; else image=$(sed -n '/^  plan-board:$/,/^  [^ ]/s/^    image: //p' docker-compose.install.yml | head -n 1); fi
  echo "$image \${ADDON_HEALTH-healthy}"; exit 0;;
 # The database's own dump, and its check (#4451): what a dump holds here is its migrations and what people wrote, in
 # $DB_FILE.written, after the mark pg_dump writes. COPY_UNREADABLE is one that cannot be read back (#4493).
 *'exec -T db pg_dump '*) [ -z "\${DUMP_FAILS:-}" ] || { echo 'pg_dump: error: connection to server failed' >&2; exit 1; }
  echo PGDMP; cat "$DB_FILE"; echo 'the database'; cat "$DB_FILE.written" 2> /dev/null; [ -z "\${AT_DUMP:-}" ] || sh -c "$AT_DUMP"; exit 0;;
 *'exec -T db pg_restore -f /dev/null') cat > /dev/null; [ -z "\${COPY_UNREADABLE:-}" ] || { echo 'pg_restore: error: could not read from input file: end of file' >&2; exit 1; }; exit 0;;
 # A copy put back (#4493): loaded into a database of its own, which takes the other's place when they are renamed.
 *'exec -T db pg_restore -U supabase_admin --exit-on-error -d gtmworks_restored')
  sed -n '2,/^the database$/p' | grep -vx 'the database' > "$DB_FILE.restored"
  [ -z "\${COPY_BREAKS:-}" ] || { echo 'pg_restore: error: unexpected end of file' >&2; exit 1; }; exit 0;;
 *'exec -T db psql -X -q -U supabase_admin -d template1 '*)
  sql=$(cat)
  case "$sql" in *'rename to gtmworks_replaced'*) [ -z "\${SWAP_FAILS:-}" ] || { echo 'ERROR:  database "postgres" is being accessed by other users' >&2; exit 3; }
   mv "$DB_FILE.restored" "$DB_FILE"; rm -f "$DB_FILE.written";; esac; exit 0;;
 *'exec -T db psql -X -U postgres -d gtmworks_restored '*) cat > /dev/null; cat "$DB_FILE.restored"; exit 0;;
 'volume inspect gtmworks-install_database') [ -f "$DB_FILE" ]; exit $?;;
 'volume inspect -f {{.CreatedAt}} gtmworks-install_database')
  # A volume made anew (its data removed, then made again) has a new creation time.
  [ -f "$DB_FILE" ] || { rm -f "$DB_FILE.created"; exit 1; }
  [ -f "$DB_FILE.created" ] || date +%s%N > "$DB_FILE.created"
  cat "$DB_FILE.created"; exit 0;;
 'run --rm -i alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -xzOf - .env.install') cat > /dev/null; printf '%s\\n' "\${ARCHIVE_ENV:-SECRET=archived}"; exit 0;;
 *'alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -xzOf - .engines/'*) printf 'ENGINE_KEY=%s\\n' "\${ARCHIVE_ENGINE_KEY:-${'a'.repeat(64)}}"; exit 0;;
 *'install-env.mjs missing') exit 0;;
 *'install-env.mjs validate complete')
  [ -z "\${ENV_INVALID:-}" ] || { echo 'SUPABASE_PUBLIC_URL must equal APP_ORIGIN' >&2; exit 1; }; exit 0;;
 'run --rm -i alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -tzf -')
  cat > /dev/null
  [ -z "\${ARCHIVE_UNLISTED:-}" ] || { echo 'tar: invalid tar magic' >&2; exit 1; }
  if [ -n "\${ARCHIVE_ENTRIES:-}" ]; then printf '%s\\n' "$ARCHIVE_ENTRIES"
  else printf '%s\\n' var/lib/postgresql/data/ var/lib/postgresql/data/PG_VERSION etc/postgresql-custom/ var/lib/storage/ opt/data/ opt/data/config.yaml .env.install; fi; exit 0;;
 *'postgres --single'*)
  [ "$8" = supabase/postgres:17@sha256:${'f'.repeat(64)} ] || exit 8
  cat > /dev/null; [ -z "\${ARCHIVE_UNREADABLE:-}" ] || { echo 'ERROR:  relation "gtmworks_install.schema_migrations" does not exist'; exit 0; }
  [ -z "\${ARCHIVE_ADDON_UNREADABLE:-}" ] || { printf '\\t 1: migrations = "%s"\\t(typeid = 25, len = -1, typmod = -1, byval = f)\\n' "\${ARCHIVE_MIGRATIONS-001.sql}"; exit 0; }
  printf '\\t 1: migrations = "%s"\\t(typeid = 25, len = -1, typmod = -1, byval = f)\\n' "\${ARCHIVE_MIGRATIONS-001.sql}"
  if [ -n "\${ARCHIVE_ADDON_MIGRATIONS:-}" ]; then
   printf '\\t 2: has_addon = "t"\\t(typeid = 16, len = 1, typmod = -1, byval = t)\\n'
   i=0
   for name in $ARCHIVE_ADDON_MIGRATIONS; do i=$((i+1)); printf '\\t %s: addon = "plan-board/%s"\\t(typeid = 25, len = -1, typmod = -1, byval = f)\\n' "$i" "$name"; done
  else
   printf '\\t 2: has_addon = "f"\\t(typeid = 16, len = 1, typmod = -1, byval = t)\\n'
  fi; exit 0;;
 # AT_PULL is what happens while an update downloads its release, before it backs up (#3079).
 # PULL_FAILS is what Docker says of a download that fails, and then NOT_HELD says that no image is held (it cannot run either).
 pull\\ *) [ -z "\${PULL_FAILS:-}" ] || { echo "$PULL_FAILS" >&2; exit 1; }; [ -z "\${AT_PULL:-}" ] || sh -c "$AT_PULL"; echo "Digest: \${2##*@}"; exit 0;;
 # The digest a moving tag names, read without a download (#3064); PROBE_FAILS is a machine without buildx.
 'buildx imagetools inspect '*) [ -z "\${PROBE_FAILS:-}" ] || exit 1; printf 'Name:      %s\\nMediaType: application/vnd.oci.image.index.v1+json\\nDigest:    sha256:%s\\n' "$4" "\${PROBE_HEX:-$MAIN_HEX}"; exit 0;;
 # The images Docker holds (HELD, one ID a line) and the ID a pull of a moving tag brought (PULLED_ID).
 'image ls --all --quiet --no-trunc') [ -z "\${LIST_FAILS:-}" ] || exit 1; [ -z "\${HELD:-}" ] || printf '%s\\n' $HELD; exit 0;;
 # Whether Docker already holds an image pinned by digest (HELD_IMAGES, references a space apart): none by default (#3195),
 # and the platform it holds those for (HELD_PLATFORM) against the one it runs (#3212).
 'image inspect --format present '*) case " \${HELD_IMAGES:-} " in *" $5 "*) exit 0;; esac; exit 1;;
 'image inspect --format {{.Os}}/{{.Architecture}} '*) case " \${HELD_IMAGES:-} " in *" $5 "*) echo "\${HELD_PLATFORM:-linux/amd64}"; exit 0;; esac; exit 1;;
 'version --format {{.Server.Os}}/{{.Server.Arch}}') echo linux/amd64; exit 0;;
 'image inspect --format {{.Id}} '*)
  ref=\${!#}
  if [ "$ref" = "\${TARGET_REF:-__none__}" ]; then printf '%s\\n' "\${TARGET_APP_ID:-sha256:\$TARGET_HEX}"; else printf '%s\\n' "\${PULLED_ID:-sha256:\$MAIN_HEX}"; fi; exit 0;;
 'image inspect --format {{.Created}} '*)
  # When each build was made: a fixture file per digest, written by the test; none reads as no time.
  [ -f "$FIXTURE/built/\${5##*sha256:}" ] || exit 1; cat "$FIXTURE/built/\${5##*sha256:}"; exit 0;;
 'image inspect'*)
  [ -z "\${NOT_HELD:-}" ] || exit 1
  case "$*" in
   *-sandbox*) printf 'ghcr.io/${repo}-sandbox@sha256:%s\\n' "$SANDBOX_HEX";;
   *) printf 'mirror.example/gtmworks@sha256:%s\\nghcr.io/%s@sha256:%s\\n' "$MAIN_HEX" "\${PRESENT:-${repo}}" "$MAIN_HEX";;
  esac; exit 0;;
 *release-assets.mjs*)
  out= wd= ref= sandbox=
  while [ $# -gt 0 ]; do
   case "$1" in
    -v) out=\${2%:/out}; shift 2;;
    -w) wd=$2; shift 2;;
    # A main image names the sandbox image built with it (#392); a third argument is one named on the command line.
    scripts/release-assets.mjs) ref=$2; sandbox=\${4:-ghcr.io/${repo}-sandbox:main@sha256:$SANDBOX_HEX}; shift $(( $# < 4 ? $# : 4 ));;
    *) shift;;
   esac
  done
  [ "$wd" = /app/release-source ] || exit 9
  sed -e "s#@REF@#$ref#g" -e "s#@SANDBOX@#$sandbox#g" -e "s#@ALPINE@#$ALPINE_REF#g" "$FIXTURE/template-install.sh" > "$out/install.sh"
  sed -e "s#@REF@#$ref#g" -e "s#@ADDON@#$ADDON_REF#g" "$FIXTURE/template-compose.yml" > "$out/docker-compose.install.yml"; exit 0;;
 *' cat /app/release-source/scripts/get.sh')
  # Each image carries its own get.sh (#437): a fixture one when the test wrote it, this branch's otherwise; an image
  # from before #437 carries none.
  [ -z "\${IMAGE_WITHOUT_GET:-}" ] || exit 1
  src=$FIXTURE/get/\${3##*:}; [ -f "$src" ] || src=$GET_SOURCE; cat "$src";;
 # The release's Engine template (#3116): its first image is the Engine's, the sandbox's is the work sandbox image's.
 *' cat /app/install/scripts/engine-template.yml') printf 'services:\\n  engine:\\n    image: %s\\n  sandbox:\\n    image: \${SANDBOX_IMAGE:-gtmworks-work-sandbox:local}\\n' "$ENGINE_REF";;
 # The new release's script of the pages' switch (#4495), played by the test's own; the real one is proved in pages-switch.test.mjs.
 *' cat /app/install/scripts/pages-switch.sh') [ -z "\${SWITCH_SCRIPT:-}" ] || cat "$SWITCH_SCRIPT";;
 *'update-decision.mjs published') cat > "\${PUBLISHED_ASKED:-/dev/null}"; [ -z "\${UNPROVEN:-}" ] || { printf '{\n  "ok": false,\n  "reason": "%s"\n}\n' "$UNPROVEN"; exit 3; }; exit 0;;
 *' ls /app/install/supabase/migrations') cat "$FIXTURE/migrations/\${3##*:}";;
 *' ls /addon/migrations') cat "$FIXTURE/addon-migrations/\${3##*:}";;
 *'exec -T db psql'*' -v step='*)
  # The updater's row (#443): each step of get.sh is one fixed statement, played here on a file of values; used is the
  # seconds since a person last acted in the app (#2889), empty for none, attempt is the row's attempt and generation the
  # history it is in (#3168).
  sql=$(cat)
  [ -z "\${UPDATES_MISSING:-}" ] || { echo 'ERROR:  relation "public.install_updates" does not exist' >&2; exit 3; }
  step= version= stage= recovery= reason= done= total= unit= claimed= wrote_generation=
  for arg; do case "$arg" in step=*) step=\${arg#step=};; version=*) version=\${arg#version=};; stage=*) stage=\${arg#stage=};;
   recovery=*) recovery=\${arg#recovery=};; reason=*) reason=\${arg#reason=};; done=*) done=\${arg#done=};; total=*) total=\${arg#total=};; unit=*) unit=\${arg#unit=};; attempt=*) claimed=\${arg#attempt=};; generation=*) wrote_generation=\${arg#generation=};; good=*) version=\${arg#good=}\$version;; esac; done
  # A database that keeps a generation may still refuse its write (#3168), as a database that cannot answer does.
  [ -z "\${GENERATION_WRITE_FAILS:-}" ] || [ "$step" != generation ] || exit 3
  # A database from before #3411 refuses the reason unfinished, as its check constraint does.
  [ -z "\${UNFINISHED_REFUSED:-}" ] || [ "$reason" != unfinished ] || { echo 'ERROR:  new row for relation "install_updates" violates check constraint "install_updates_reason_check"' >&2; exit 3; }
  button=t auto=f state=idle used= attempt= generation=
  [ ! -f "$UPDATES_FILE" ] || . "$UPDATES_FILE"
  # A result names the attempt of the run that wrote it (#3168): a statement written for another attempt updates no row.
  case "$step" in
   updated|current|failed) if printf '%s' "$sql" | grep -q "where attempt=:'attempt'"; then [ -z "$claimed" ] || [ "$claimed" = "\${attempt:-}" ] || exit 0; fi;;
  esac
  # Update now's stages (#3098) go to a log of their own, written only while the row says updating, as the statement does;
  # a failed update's stage, recovery and reason too.
  # That the updater ran (#5766), with what is left of a short disk: a log of its own, as every run says it.
  if [ "$step" = ran ]; then for arg; do case "$arg" in disk=*) printf '%s\n' "\${arg#disk=}" >> "$UPDATES_LOG.ran";; esac; done; exit 0; fi
  if [ "$step" = stage ]; then [ "\${state:-}" != updating ] || printf '%s %s %s %s\n' "$stage" "$done" "$total" "$unit" >> "$UPDATES_LOG.stages"; exit 0; fi
  [ "$step" != failed ] || printf '%s %s %s\n' "$stage" "$recovery" "$reason" >> "$UPDATES_LOG.outcome"
  # Why the pages wait (#4495) is a code among the values.
  [ "$step" != pages-waiting ] || version=$reason
  printf '%s %s\n' "$step" "$version" >> "$UPDATES_LOG"
  case "$step" in
   read) if [ -n "\${READ_ROW:-}" ]; then printf '%s\n' "$READ_ROW"; else echo "$button|$auto|$state|$used|$attempt|$generation"; fi;;
   button-on) button=t;; button-off) button=f;; auto-on) auto=t;; auto-off) auto=f;;
   ignore) state=idle;; updating) state=updating; [ -z "\${AT_UPDATING:-}" ] || sh -c "$AT_UPDATING";; checked) ;; updated|failed|current) state=$step;;
   requested) [ "$state" != updating ] || state=requested;;
   settled) [ "$state" != failed ] || state=idle;;
   generation) generation=$wrote_generation;; backup-good|backup-failed) ;;
   generation-column) [ -z "\${NO_GENERATION_COLUMN:-}" ] || { printf 'f\\n'; exit 0; }; printf 't\\n'; exit 0;;
  esac
  if [ -n "\${attempt:-}" ]; then printf 'button=%s auto=%s state=%s used=%s attempt=%s' "$button" "$auto" "$state" "$used" "$attempt" > "$UPDATES_FILE"
  else printf 'button=%s auto=%s state=%s used=%s' "$button" "$auto" "$state" "$used" > "$UPDATES_FILE"; fi
  if [ -n "\${generation:-}" ]; then printf ' generation=%s' "$generation" >> "$UPDATES_FILE"; fi
  printf '\n' >> "$UPDATES_FILE";;
 *'exec -T db psql'*' -v addon='*)
  # The Add-ons' rows (#1367): the waiting requests come from ADDON_ROWS, every write is logged with its values.
  sql=$(cat)
  case "$sql" in
   *"select 'installed'"*) [ -z "\${ADDON_INSTALLED:-}" ] || echo installed;;
   *"select addon from"*) [ -z "\${ADDON_ROWS:-}" ] || printf '%s\n' "\${ADDON_ROWS%%|*}";;
   *"select coalesce(version,'')"*) printf '%s\n' "\${ADDON_ROWS#*|}";;
   *) pinned=
    for arg; do case "$arg" in pinned=*) pinned=\${arg#pinned=};; esac; done
    # ADDON_ROW holds the row as "state pinned" (#3474): a write whose where clause names the pin, or a failed state,
    # changes it only when the row matches, as the database would, and only those are logged; ten minutes have never
    # passed since a failure, and a Company always wants the Add-on, so the run's first drop changes nothing.
    if [ -n "\${ADDON_ROW:-}" ] && [ -f "$ADDON_ROW" ]; then
     read -r row_state row_pin < "$ADDON_ROW" || true
     case "$sql" in *"pinned is not distinct from"*) [ "$row_pin" = "$pinned" ] || exit 0;; esac
     case "$sql" in *"pinned is distinct from"*) [ "$row_pin" != "$pinned" ] || exit 0;; esac
     case "$sql" in *"and state='failed'"*) [ "$row_state" = failed ] || exit 0;; esac
     case "$sql" in *"not exists(select 1 from public.company_addons"*) ;; *"set state='"*) row_state=$(printf '%s' "$sql" | sed -n "s/.*set state='\\([a-z]*\\)'.*/\\1/p" | head -n 1);; esac
     case "$sql" in *"pinned=nullif"*) row_pin=$pinned;; esac
     printf '%s %s\\n' "$row_state" "$row_pin" > "$ADDON_ROW"
    fi
    for arg; do case "$arg" in addon=*|version=*|pinned=*) sql="$sql $arg";; esac; done; printf '%s' "$sql" | tr '\\n' ' ' >> "$ADDONS_LOG"; echo >> "$ADDONS_LOG";;
  esac;;
 *'exec -T db psql'*)
  sql=$(cat)
  case "$sql" in *pg_database_size*) echo "\${DB_SIZE:-1000}"; exit 0;; esac
  [ ! -f "$DB_FILE" ] || cat "$DB_FILE"
  case "$sql" in *plan_board.migrations*) [ ! -f "$ADDON_FILE" ] || sed 's#^#plan-board/#' "$ADDON_FILE";; esac;;
 *'config --services') printf 'db\\nweb\\nworker\\n'; [ "\${COMPOSE_PROFILES:-}" != addons ] || echo plan-board;;
 'ps -q --filter name=^gtmworks-') echo id-engine-running;;
 *' ps -aq '*) eval "service=\\\${$#}"; echo "id-$service";;
 inspect\\ *) eval "id=\\\${$#}"; case "$id" in "id-\${UNHEALTHY:-none}"|"\${ENGINE_STOPPED:-none}") echo exited;; "\${ENGINE_RESTARTING:-none}") echo restarting;; "\${ENGINE_UNKNOWN:-none}") exit 1;; id-worker) echo running;; *) echo 'running healthy';; esac;;
 # The Engines the updater asks before an automatic update (#2119): BUSY_ENGINES is what scripts/engines-busy.mjs prints
 # (the Engines working, then its Unverified: and Note: lines, #3096), BUSY_FAIL an app that does not answer at all, and
 # ENGINES_ASKED a file that keeps what the updater handed it.
 # BUSY_LATER names a file that, once it exists, holds the Engines working from then on (#3079).
 *'exec -T web node scripts/engines-busy.mjs'*) asked=$(cat); printf '%s\\n' "$asked" >> "\${ENGINES_ASKED:-/dev/null}"; [ -z "\${BUSY_FAIL:-}" ] || exit 1; [ -z "\${BUSY_ENGINES:-}" ] || printf '%s\\n' "$BUSY_ENGINES"
  # BUSY_ONE is one Engine at work, said only when that one is asked about (#4492).
  [ -z "\${BUSY_ONE:-}" ] || case "$asked" in *"$BUSY_ONE"*) echo "Engine $BUSY_ONE: 1 Agent working";; esac
  [ -z "\${BUSY_LATER:-}" ] || [ ! -f "$BUSY_LATER" ] || cat "$BUSY_LATER"; exit 0;;
 *'exec -T web node'*) echo 'http://gateway:8080/api/health 200';;
 *'exec -i -u hermes gtmworks-engine-'*'hermes auth add anthropic'*) echo 'Open this address in a browser: https://claude.example/oauth';;
 # The Engine's own live work report, asked inside it through its gateway's control socket (#3096): LIVE_WORK is the
 # line the probe prints, PROBE_SEEN a file that keeps the probe it was handed.
 *'exec -i -u hermes gtmworks-engine-'*' /opt/hermes/.venv/bin/python -') cat > "\${PROBE_SEEN:-/dev/null}"; [ -z "\${LIVE_WORK:-}" ] || printf '%s\\n' "$LIVE_WORK";;
esac
exit 0
`;
// The schedulers the updater goes in (#443): systemctl answers only when the test gives the user a systemd manager, and
// enabling the timer leaves its link in the user's unit folder, as systemd's own does (#4499);
// crontab keeps its table in a file, and loginctl says linger is off and cannot turn it on.
const fakeSystemctl=`#!/bin/sh
printf '%s\\n' "$*" >> "$SCHEDULER_LOG"
[ -n "\${SYSTEMD_USER:-}" ] || exit 1
case "$*" in
 '--user is-enabled gtmworks-updater.timer') [ -f "$SCHEDULER_LOG.enabled" ]; exit $?;;
 '--user enable --now gtmworks-updater.timer') : > "$SCHEDULER_LOG.enabled"
  units=\${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user
  mkdir -p "$units/timers.target.wants" && ln -sf "$units/gtmworks-updater.timer" "$units/timers.target.wants/gtmworks-updater.timer";;
esac
exit 0
`;
const fakeCrontab=`#!/bin/sh
case "$1" in -l) cat "$CRONTAB_FILE" 2> /dev/null;; -) cat > "$CRONTAB_FILE";; *) exit 2;; esac
`;
const fakeLoginctl=`#!/bin/sh
printf 'loginctl %s\\n' "$*" >> "$SCHEDULER_LOG"
case "$1" in show-user) echo no;; *) exit 1;; esac
`;
// The machine's clock (#3138): once a test sets it, CLOCK_FILE holds the one instant, in seconds since the epoch, that
// every date the updater runs reads, so the test's own timestamps and its updater runs share it and time passes only
// when the test moves it. Until then date reads the real clock.
const fakeDate=`#!/bin/sh
[ -s "$CLOCK_FILE" ] || exec "$REAL_DATE" "$@"
exec "$REAL_DATE" -d "@$(cat "$CLOCK_FILE")" "$@"
`;
const fakeMv=`#!/bin/sh
case "$#:\${CUT_BEFORE:-}:$1" in
 "2:$2:"*/.gtmworks-download.*/"$2") kill -9 "$PPID"; exit 9;;
esac
exec "$REAL_MV" "$@"
`;
const fakeCurl=`#!/bin/sh
out= url=
while [ $# -gt 0 ]; do case "$1" in -o) out=$2; shift;; --retry) shift;; -*) ;; *) url=$1;; esac; shift; done
printf '%s\\n' "$url" >> "$CURL_LOG"
# AT_DOWNLOAD is what happens on the install while a release's files download: a Member comes back (#3411).
case "$url" in https://github.com/${repo}/releases/download/*) [ -z "\${AT_DOWNLOAD:-}" ] || sh -c "$AT_DOWNLOAD";; esac
case "$url" in
 'https://api.github.com/repos/${repo}/releases?per_page=100&page=1'|'https://api.github.com/repos/${repo}/releases?per_page=100') src=$FIXTURE/releases.json;;
 'https://api.github.com/repos/${repo}/releases?per_page=100&page='*) src=$FIXTURE/releases-\${url##*page=}.json; [ -f "$src" ] || { echo '[]'; exit 0; };;
 https://github.com/${repo}/releases/download/*) src=$FIXTURE/\${url#https://github.com/${repo}/releases/download/};;
 https://raw.githubusercontent.com/${repo}/*/scripts/get.sh)
  at=\${url#https://raw.githubusercontent.com/${repo}/}; src=$FIXTURE/raw/\${at%%/*}; [ -f "$src" ] || src=$GET_SOURCE;;
 file://*) src=\${url#file://};;
 *) exit 6;;
esac
[ -f "$src" ] || exit 22
if [ -n "$out" ]; then cp "$src" "$out"; else cat "$src"; fi
`;

// A machine with fake docker and curl, an empty home, and GitHub Releases served from a fixture folder.
export function machine(t,{list=['v1.2.3','nightly','v1.10.0','v2.0.0-rc1','v1.3.0','v1.3.1'],prerelease=[],docker=true,cron=true}={}) {
 const root=mkdtempSync(join(tmpdir(),'gtmworks-get-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const [home,fixture,bin,work]=['home','fixture','bin','work'].map(name=>join(root,name));
 for(const folder of [home,join(fixture,'migrations'),join(fixture,'addon-migrations'),join(fixture,'get'),join(fixture,'raw'),bin,work]) mkdirSync(folder,{recursive:true});
 writeFileSync(join(fixture,'template-install.sh'),installerTemplate);
 writeFileSync(join(fixture,'template-compose.yml'),composeTemplate);
 // The API answers pretty-printed objects with many fields; only tag_name names a release, and a release GitHub marks
 // prerelease says so in a field of its own.
 writeFileSync(join(fixture,'releases.json'),JSON.stringify(list.map(tag=>({url:'x',name:`Release ${tag}`,tag_name:tag,draft:false,immutable:false,prerelease:prerelease.includes(tag),body:'notes, "tag_name": "v9.9.9", "prerelease": true'})),null,2));
 for(const [tag,release] of Object.entries(releases)) {
  mkdirSync(join(fixture,tag));
  writeFileSync(join(fixture,tag,'install.sh'),installerTemplate.replaceAll('@REF@',ref(tag)).replaceAll('@SANDBOX@',sandboxRef(tag)).replaceAll('@ALPINE@',alpineRef));
  const compose=composeTemplate.replaceAll('@REF@',ref(tag));
  writeFileSync(join(fixture,tag,'docker-compose.install.yml'),release.addon?compose.replaceAll('@ADDON@',addonRef(tag)):compose.replace(/  plan-board:\n.*\n/,''));
  writeFileSync(join(fixture,'migrations',release.hex),release.migrations.join('\n')+'\n');
  if(release.addon) writeFileSync(join(fixture,'addon-migrations',release.addon),release.addonMigrations.join('\n')+'\n');
 }
 writeFileSync(join(fixture,'migrations',mainHex),'001.sql\n002.sql\n003.sql\n004.sql\n');
 writeFileSync(join(fixture,'addon-migrations',mainAddonHex),'0001_boards.sql\n0014_files.sql\n');
 if(docker) writeFileSync(join(bin,'docker'),fakeDocker,{mode:0o755});
 writeFileSync(join(bin,'curl'),fakeCurl,{mode:0o755});
 writeFileSync(join(bin,'mv'),fakeMv,{mode:0o755});
 writeFileSync(join(bin,'date'),fakeDate,{mode:0o755});
 writeFileSync(join(bin,'systemctl'),fakeSystemctl,{mode:0o755});
 writeFileSync(join(bin,'loginctl'),fakeLoginctl,{mode:0o755});
 if(cron) writeFileSync(join(bin,'crontab'),fakeCrontab,{mode:0o755});
 const logs={DOCKER_LOG:join(root,'docker.log'),CURL_LOG:join(root,'curl.log'),INSTALLER_LOG:join(root,'installer.log'),RESTORE_LOG:join(root,'restore.log'),DB_FILE:join(root,'database'),
  UPDATES_LOG:join(root,'updates.log'),UPDATES_FILE:join(root,'updates'),SCHEDULER_LOG:join(root,'scheduler.log'),CRONTAB_FILE:join(root,'crontab'),ADDONS_LOG:join(root,'addons.log')};
 const clockFile=join(root,'clock');
 const env={HOME:home,PATH:`${bin}:${tools}`,REAL_MV:join(tools,'mv'),REAL_DATE:join(tools,'date'),REAL_NODE:process.execPath,WARM_HELPER:resolve('scripts/update-warmup.mjs'),WARM_CANDIDATE_FILE:join(root,'warm-candidate'),CLOCK_FILE:clockFile,FIXTURE:fixture,GET_SOURCE:getScript,MAIN_HEX:mainHex,SANDBOX_HEX:sandboxHex,ADDON_FILE:join(root,'addon-database'),ADDON_REF:mainAddonRef,ENGINE_REF:engineRef,ALPINE_REF:alpineRef,...logs};
 const spawn=(args,{extra={},input,cwd=work}={})=>spawnSync('/bin/sh',args,{cwd,env:{...env,...extra},encoding:'utf8',input});
 const read=path=>existsSync(path)?readFileSync(path,'utf8'):'';
 const dir=join(home,'gtmworks');
 // The machine's clock, in seconds since the epoch: the instant a test set, or the real clock until one does.
 const now=()=>existsSync(clockFile)?Number(readFileSync(clockFile,'utf8')):Math.floor(Date.now()/1000);
 const freeze=(at=Math.floor(Date.now()/1000))=>{ writeFileSync(clockFile,`${at}\n`); return at; };
 return {root,home,work,dir,env,
  // The Engines watched idle for two hours (#2889): the updater's own record, as an hour of its runs leaves it.
  now,
  // Stops the clock at an instant (now, by default); tick moves it on by whole seconds.
  freeze,tick:seconds=>freeze(now()+seconds),
  // The hour on the machine's clock, some hours on, as the updater's date +%H writes it (its time zone, two digits).
  hour:(later=0)=>spawnSync(join(tools,'date'),['-d',`@${now()+later*3600}`,'+%H'],{env,encoding:'utf8'}).stdout.trim(),
  idle:()=>writeFileSync(join(dir,'.gtmworks-busy-at'),`${now()-7200}\n`),
  // The nightly backup (#4493) is due at an hour of the clock, so it stays out of every test but its own: last made a
  // moment before each command, until a test of it takes the record away.
  line:(args=[],options)=>{ const run=spawn([getScript,...args],options); if(existsSync(dir)) writeFileSync(join(dir,'.gtmworks-nightly-backup'),'just made\n'); return run; },
  piped:(args=[],options)=>spawn(['-s','--',...args],{...options,input:getText}),
  gtmworks:(args=[],options)=>{ const nights=join(dir,'.gtmworks-nightly-backup'); if(read(nights)==='just made\n') { writeFileSync(nights,`${now()}\n`); const run=spawn([join(home,'.local/bin/gtmworks'),...args],options); if(existsSync(nights)) writeFileSync(nights,'just made\n'); return run; } return spawn([join(home,'.local/bin/gtmworks'),...args],options); },
  spawnIn:(args,options)=>spawn(args.slice(1),options),
  docker:()=>read(logs.DOCKER_LOG),curl:()=>read(logs.CURL_LOG),// The updater's every run first asks the installer to mount the work disks after a restart (#507): listed apart.
  installer:()=>read(logs.INSTALLER_LOG).split('\n').filter(line=>line&&!line.endsWith(' disks')),
  // What the installer was asked to do, without the release that did it.
  steps:()=>read(logs.INSTALLER_LOG).split('\n').filter(line=>/ (backup|update|install|restore|save-since)\b/.test(line)).map(line=>line.split(' ')[1]),
  disks:()=>read(logs.INSTALLER_LOG).split('\n').filter(line=>line.endsWith(' disks')),
  file:name=>read(join(dir,name)),
  clear:()=>{ for(const path of [logs.DOCKER_LOG,logs.CURL_LOG,logs.INSTALLER_LOG,logs.RESTORE_LOG]) rmSync(path,{force:true}); },
  restoreLog:()=>read(logs.RESTORE_LOG),
  updates:()=>read(logs.UPDATES_LOG).split('\n').filter(Boolean),row:()=>read(logs.UPDATES_FILE).trim(),
  setRow:row=>writeFileSync(logs.UPDATES_FILE,row+'\n'),crontab:()=>read(logs.CRONTAB_FILE),scheduler:()=>read(logs.SCHEDULER_LOG),
  clearUpdates:()=>{ for(const file of [logs.UPDATES_LOG,`${logs.UPDATES_LOG}.stages`,`${logs.UPDATES_LOG}.outcome`]) rmSync(file,{force:true}); },
  ran:()=>read(`${logs.UPDATES_LOG}.ran`).split('\n').slice(0,-1),stages:()=>read(`${logs.UPDATES_LOG}.stages`).split('\n').filter(Boolean),outcomes:()=>read(`${logs.UPDATES_LOG}.outcome`).split('\n').filter(Boolean),addons:()=>read(logs.ADDONS_LOG).split('\n').filter(Boolean)};
}
export const ok=(result,label='')=>assert.equal(result.status,0,`${label}\n${result.stdout}\n${result.stderr}`);
// A process that holds a lock file, as a running install (.install.lock) or a person's update (update.lock) does.
// With `until`, it lets go once that file exists, first copying `migrate` ([from,to]) as a step that migrated would.
export const holdLock=async(t,file,{until='',migrate=['','']}={})=>{
 const script='exec 9>"$1"; flock -n 9 || exit 1; echo held; [ -n "$2" ] || exec sleep 60; while [ ! -f "$2" ]; do sleep 0.1; done; [ -z "$3" ] || cp "$3" "$4"';
 const holder=spawn('sh',['-c',script,'sh',file,until,...migrate]);
 t.after(()=>holder.kill('SIGKILL'));
 await new Promise(resolve=>holder.stdout.once('data',resolve));
 return {release:async()=>{ const gone=new Promise(resolve=>holder.once('exit',resolve)); holder.kill('SIGKILL'); await gone; }};
};
// A moment as a person reads it on a server that keeps UTC.
export const utc=seconds=>`${new Date(seconds*1000).toISOString().slice(0,16).replace('T',' ')} UTC`;
