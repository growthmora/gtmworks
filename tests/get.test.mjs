import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync, cpSync, copyFileSync, realpathSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { load } from 'js-yaml';
import { installJob } from './install-job.mjs';
import { repository } from '../lib/repository.mjs';
import { stampGet } from '../scripts/repository.mjs';

// The one line (#51) and the gtmworks command it leaves (#52), run with docker and curl replaced: GitHub Releases is a
// fixture folder, and each release's install.sh is a stand-in that records what it was asked to do. install.sh itself is
// tested in tests/release.test.mjs and tests/install.test.mjs; the real install runs in CI's install job.
const getScript=resolve('scripts/get.sh');
const getText=readFileSync(getScript,'utf8');
const repo=repository;
const hex=letter=>letter.repeat(64);
const releases={
 // A release from before #1546 (#1672): its compose file has no Plan board Add-on service, and it carries none of its migrations.
 'v1.1.0':{hex:hex('5'),addon:null,migrations:['001.sql'],addonMigrations:[]},
 'v1.2.3':{hex:hex('a'),addon:hex('1'),migrations:['001.sql'],addonMigrations:['0001_boards.sql']},
 'v1.3.0':{hex:hex('b'),addon:hex('2'),migrations:['001.sql','002.sql'],addonMigrations:['0001_boards.sql']},
 'v1.3.1':{hex:hex('d'),addon:hex('3'),migrations:['001.sql','002.sql'],addonMigrations:['0001_boards.sql']},
 'v1.3.2':{hex:hex('8'),addon:hex('6'),migrations:['001.sql','002.sql'],addonMigrations:['0001_boards.sql','0014_files.sql']},
 'v1.10.0':{hex:hex('c'),addon:hex('4'),migrations:['001.sql','002.sql','003.sql'],addonMigrations:['0001_boards.sql','0014_files.sql']},
};
const mainHex=hex('e');
const sandboxHex=hex('9');
const mainAddonHex=hex('7');
const ref=tag=>`ghcr.io/${repo}:${tag.slice(1)}@sha256:${releases[tag].hex}`;
const sandboxRef=tag=>`ghcr.io/${repo}-sandbox:${tag.slice(1)}@sha256:${releases[tag].hex}`;
const addonRef=tag=>`ghcr.io/${repo}-plan-board:0.1.0@sha256:${releases[tag].addon}`;
const mainRef=`ghcr.io/${repo}:main@sha256:${mainHex}`;
const mainSandboxRef=`ghcr.io/${repo}-sandbox:main@sha256:${sandboxHex}`;
const mainAddonRef=`ghcr.io/${repo}-plan-board:0.1.0@sha256:${mainAddonHex}`;
// The Engine image a release's template pins (#3116).
const engineRef=`nousresearch/hermes-agent:v9.9.9@sha256:${'e'.repeat(64)}`;
// The alpine helper a release's installer names (#3186), here one of its own so its download is told apart.
const alpineRef=`alpine:3.99@sha256:${'d'.repeat(64)}`;

// Every system tool but docker, curl and the schedulers the updater is put in (#443), and date, which each machine's
// own bin shadows with its clock (#3138), so a test can take Docker away without taking sh, sed or node with it.
const tools=mkdtempSync(join(tmpdir(),'gtmworks-get-tools-'));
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
  # AT_BACKUP is what happens on the install while the backup copies: a Member comes back, an Agent begins working (#3079).
  [ -z "\${AT_BACKUP:-}" ] || sh -c "$AT_BACKUP"
  # BACKUP_NAME names the archive as the real installer does (gtmworks-<UTC time>Z-<pid>.tgz), for the tests that prune.
  name=\${BACKUP_NAME:-gtmworks-test.tgz}; mkdir -p "$2"; : > "$2/$name"; echo 'Copying...'; echo "Backup: $2/$name"; exit 0;;
 restore) [ -z "\${RESTORE_FAILS:-}" ] || exit 1; exit 0;;
 # The files written since a kept backup, saved before it is put back (#4451): the real one is proved in install.test.mjs.
 save-since) [ -z "\${SAVE_FAILS:-}" ] || { echo 'tar: write error: No space left on device' >&2; exit 1; }
  echo "files written since $2" > "$3"; exit 0;;
 # Whether every Company's Agents can take the release after the pages (#4492): the real one is proved in leaves-agents.test.mjs.
 agents-follow) [ -z "\${AGENTS_FOLLOW:-}" ] || exit 0; echo 'it pins another Engine than gtmworks-engine-first runs.'; exit 1;;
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
 echo 'The automatic update waits: only the database was copied, and it starts the Engine again. Nothing was migrated: the next try takes the full backup.'; exit 76
fi
[ -z "\${GTMWORKS_AGENTS_FOLLOW:-}" ] || echo 'pages alone' >> "$INSTALLER_LOG"
[ -f .env.install ] || echo "SECRET=$$" > .env.install
# A release whose image cannot be pulled fails before the record goes, as the real installer's docker pull does (#3098).
case " \${PULL_FAIL_REFS:-} " in *" $release_image "*) echo "Error response from daemon: manifest for $release_image not found" >&2; exit 1;; esac
# The record from before, which the real installer writes again when this release's Engines do not start (#583).
kept=$(cat .install-release 2> /dev/null || true)
rm -f .install-release
# An Engine that does not start after the migrations ran (#3411): an update records the release from before again, an
# install records none, and this release's files stay, as the real installer and get.sh leave them.
if [ "$release_image" = "\${ENGINE_FAIL_REF:-}" ]; then cp "$FIXTURE/migrations/\${release_image##*:}" "$DB_FILE"; [ "$op" != update ] || [ -z "$kept" ] || printf '%s\\n' "$kept" > .install-release; echo 'The Engine gtmworks-engine-rs-learning-d2b7a0a8 did not start.' >&2; exit 1; fi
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
const composeTemplate=`services:\n  db:\n    image: supabase/postgres:17@sha256:${'f'.repeat(64)}\n  web:\n    image: @REF@\n  worker:\n    image: @REF@\n  plan-board:\n    image: @ADDON@\nvolumes:\n  database:\n`;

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
 *update-warmup-probe.mjs*)
  if [ -n "\${WARM_FINGERPRINT_MARKER:-}" ] && [ -n "\${WARM_CHANGE_FINGERPRINT:-}" ]; then : > "$WARM_FINGERPRINT_MARKER"; fi
  if [ -n "\${WARM_PROBE_FAIL_FILE:-}" ] && [ -f "$WARM_PROBE_FAIL_FILE" ]; then rm -f "$WARM_PROBE_FAIL_FILE"; echo '{"ok":false,"code":"board-gate","reason":"the Add-on gate answered 503"}'; exit 3; fi
  case "$*" in
   *gateway:8080*) [ -z "\${WARM_ROUTED_FAIL:-}" ] || { [ -z "\${WARM_ROUTED_FAIL_MARKER:-}" ] || : > "$WARM_ROUTED_FAIL_MARKER"; echo '{"ok":false,"code":"board-gate","reason":"the routed pair did not verify"}'; exit 3; };;
   *) [ -z "\${WARM_PROBE_FAIL:-}" ] || { echo '{"ok":false,"code":"board-gate","reason":"the Add-on gate answered 503"}'; exit 3; };;
  esac
  echo '{"ok":true,"code":"probed","identity":"fixture","cleanup":{"ok":true,"errors":[]}}'; exit 0;;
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
 pull\\ *) [ -z "\${PULL_FAILS:-}" ] || exit 1; [ -z "\${AT_PULL:-}" ] || sh -c "$AT_PULL"; echo "Digest: \${2##*@}"; exit 0;;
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
  if [ "$step" = stage ]; then [ "\${state:-}" != updating ] || printf '%s %s %s %s\n' "$stage" "$done" "$total" "$unit" >> "$UPDATES_LOG.stages"; exit 0; fi
  [ "$step" != failed ] || printf '%s %s %s\n' "$stage" "$recovery" "$reason" >> "$UPDATES_LOG.outcome"
  printf '%s %s\n' "$step" "$version" >> "$UPDATES_LOG"
  case "$step" in
   read) if [ -n "\${READ_ROW:-}" ]; then printf '%s\n' "$READ_ROW"; else echo "$button|$auto|$state|$used|$attempt|$generation"; fi;;
   button-on) button=t;; button-off) button=f;; auto-on) auto=t;; auto-off) auto=f;;
   ignore) state=idle;; updating) state=updating;; checked) ;; updated|failed|current) state=$step;;
   requested) [ "$state" != updating ] || state=requested;;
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
 *'config --services') printf 'db\\nweb\\nworker\\n';;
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
function machine(t,{list=['v1.2.3','nightly','v1.10.0','v2.0.0-rc1','v1.3.0','v1.3.1'],prerelease=[],docker=true,cron=true}={}) {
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
  // The nightly backup (#4493) is due at an hour of the clock, so it stays out of every test but its own: last made far
  // from now.
  line:(args=[],options)=>{ const run=spawn([getScript,...args],options); if(existsSync(dir)) writeFileSync(join(dir,'.gtmworks-nightly-backup'),'99999999999\n'); return run; },
  piped:(args=[],options)=>spawn(['-s','--',...args],{...options,input:getText}),
  gtmworks:(args=[],options)=>spawn([join(home,'.local/bin/gtmworks'),...args],options),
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
  stages:()=>read(`${logs.UPDATES_LOG}.stages`).split('\n').filter(Boolean),outcomes:()=>read(`${logs.UPDATES_LOG}.outcome`).split('\n').filter(Boolean),addons:()=>read(logs.ADDONS_LOG).split('\n').filter(Boolean)};
}
const ok=(result,label='')=>assert.equal(result.status,0,`${label}\n${result.stdout}\n${result.stderr}`);

test('options: each wrong one stops with usage before Docker, curl or any folder is touched', t => {
 const m=machine(t);
 for(const args of [['--version','1.2.3'],['--version','v1.2'],['--version=v1.2.3-rc1'],['--channel','beta'],['--version','v1.2.3','--channel','main'],
  ['--no-backup'],['status','--version','v1.2.3'],['backup','--channel','main'],['restore'],['frobnicate'],['--dir'],['--bogus'],['update','extra'],['status','--no-backup'],['update','--yes'],['--version',`main@sha256:${mainHex}`],['backup','--version',`main@sha256:${mainHex}`],['update','--version','main@sha256:abc'],
  ['sign-in','--company','Acme'],['sign-in','gemini','--company','Acme'],['sign-in','claude'],['status','--company','Acme'],['sign-in','claude','--company']]) {
  const result=m.line(args);
  assert.equal(result.status,2,`${args.join(' ')}: ${result.stderr}`);
  assert.match(result.stderr,/Usage:/,args.join(' '));
  assert.equal(m.docker()+m.curl(),'',args.join(' '));
  assert.deepEqual(readdirSync(m.home),[],args.join(' '));
 }
 // The gtmworks command told nothing does nothing; help is not an error.
 assert.equal(m.line(['--command']).status,2);
 const help=m.line(['--help']);
 assert.equal(help.status,0);
 assert.match(help.stderr,/--channel stable/);
 assert.equal(m.docker(),'');
});

test('gtmworks sign-in claude runs the Engine\'s own Claude sign-in in the Company\'s Engine, found by its record (#384)', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 // The sign-in's Engine lookup is the installer's own (#378, T4), as the Company commands are: get.sh only hands it on.
 assert.doesNotMatch(getText,/engine_row|company_engines/);
 assert.match(getText,/sh \.\/install\.sh sign-in "\$provider" --company "\$company"/);
 // The real installer runs here, because it owns the lookup and the container the sign-in runs in.
 writeFileSync(join(m.dir,'install.sh'),readFileSync('scripts/install.sh','utf8').replace('release_image=',`release_image=${ref('v1.10.0')}`).replace('sandbox_image=',`sandbox_image=${sandboxRef('v1.10.0')}`));
 const row='http://gtmworks-engine-first:8642|RS Learning\n';
 // By the Company's name: the record names the Engine, and the Engine's own sign-in runs in it on its root profile.
 writeFileSync(m.env.DB_FILE,row);
 const named=m.gtmworks(['sign-in','claude','--company','RS Learning']);
 ok(named,'sign-in by name');
 assert.match(named.stdout,/Signing RS Learning in to Claude on its Engine: gtmworks-engine-first/);
 assert.match(named.stdout,/https:\/\/claude\.example\/oauth/);
 const docker=m.docker();
 assert.match(docker,/exec -T db psql .*-v company=RS Learning/);
 assert.match(docker,/exec -i -u hermes gtmworks-engine-first hermes auth add anthropic --type oauth --no-browser/);
 // By the Company's id, the same Engine.
 m.clear();
 ok(m.gtmworks(['sign-in','claude','--company','c-1']),'sign-in by id');
 assert.match(m.docker(),/exec -i -u hermes gtmworks-engine-first hermes auth add anthropic/);
 // A Company the install does not have, or a name two Companies share: a plain message, and no Engine is asked.
 m.clear(); writeFileSync(m.env.DB_FILE,'');
 const missing=m.gtmworks(['sign-in','claude','--company','Nope']);
 assert.notEqual(missing.status,0);
 assert.match(missing.stderr,/No Company in .* is named Nope/);
 assert.doesNotMatch(m.docker(),/auth add anthropic/);
 writeFileSync(m.env.DB_FILE,'http://gtmworks-engine-first:8642|Same\nhttp://gtmworks-engine-first:8642|Same\n');
 const two=m.gtmworks(['sign-in','claude','--company','Same']);
 assert.notEqual(two.status,0);
 assert.match(two.stderr,/More than one Company .* is named Same/);
 assert.doesNotMatch(m.docker(),/auth add anthropic/);
 // A record whose address names no Engine container of this install: refused, and nothing is run.
 m.clear(); writeFileSync(m.env.DB_FILE,'http://db:5432|RS Learning\n');
 const stray=m.gtmworks(['sign-in','claude','--company','RS Learning']);
 assert.notEqual(stray.status,0);
 assert.match(stray.stderr,/names no Engine of this install/);
 assert.doesNotMatch(m.docker(),/auth add anthropic/);
 // The whole address must name an Engine of this install: no trailing path, port or host part slips past the check.
 for(const address of ['http://gtmworks-engine-first:9999','http://gtmworks-engine-first:8642/other','http://gtmworks-engine-first.evil:8642','https://gtmworks-engine-first:8642']) {
  m.clear(); writeFileSync(m.env.DB_FILE,`${address}|RS Learning\n`);
  const refused=m.gtmworks(['sign-in','claude','--company','RS Learning']);
  assert.notEqual(refused.status,0,address);
  assert.match(refused.stderr,/names no Engine of this install/,address);
  assert.doesNotMatch(m.docker(),/auth add anthropic/,address);
 }
 // A Company's name may hold `|`: the address is read first, so the name can never move the sign-in into another
 // Company's Engine, and the whole address is checked before anything runs.
 m.clear(); writeFileSync(m.env.DB_FILE,'http://gtmworks-engine-first:8642|Acme|x://gtmworks-engine-other/\n');
 const hostile=m.gtmworks(['sign-in','claude','--company','Acme|x://gtmworks-engine-other/']);
 ok(hostile,'a hostile Company name');
 assert.match(hostile.stdout,/Signing Acme\|x:\/\/gtmworks-engine-other\/ in to Claude on its Engine: gtmworks-engine-first/);
 assert.match(m.docker(),/exec -i -u hermes gtmworks-engine-first hermes auth add anthropic --type oauth --no-browser/);
 assert.doesNotMatch(m.docker(),/-u hermes gtmworks-engine-other/);
});

test('gtmworks company password-link is the installer\'s own, handed on with its Company and email (#955)', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 const result=m.gtmworks(['company','password-link','Acme','--email','a@example.com']);
 ok(result,'company password-link');
 // get.sh keeps the gtmworks command's own options, then hands the rest of the line to install.sh, which owns the
 // Company scripts: the new subcommand reaches it unchanged, as `company add` and `company link` do.
 assert.deepEqual(m.installer(),[`${hex('c')} company password-link Acme --email a@example.com`]);
});

test('gtmworks install-owner hands its email to the installer, and --email belongs to it alone (#2685)', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 ok(m.gtmworks(['install-owner','--email','a@example.com']),'install-owner');
 assert.deepEqual(m.installer(),[`${hex('c')} install-owner --email a@example.com`]);
 m.clear();
 const missing=m.gtmworks(['install-owner']);
 assert.notEqual(missing.status,0);
 assert.match(missing.stderr,/gtmworks install-owner needs --email <email>/);
 const elsewhere=m.gtmworks(['status','--email','a@example.com']);
 assert.notEqual(elsewhere.status,0);
 assert.match(elsewhere.stderr,/--email belongs to gtmworks install-owner\./);
 assert.deepEqual(m.installer(),[],'a refused command runs no installer');
});

test('the line installs the highest published vX.Y.Z by default, --version that release, --dir that folder', t => {
 const m=machine(t);
 const latest=m.line();
 ok(latest);
 const urls=m.curl().split('\n');
 assert.equal(urls[0],`https://api.github.com/repos/${repo}/releases?per_page=100&page=1`);
 for(const file of ['docker-compose.install.yml','install.sh']) assert.ok(urls.includes(`https://github.com/${repo}/releases/download/v1.10.0/${file}`),file);
 assert.match(latest.stdout,new RegExp(`^Installing gtmworks v1\\.10\\.0 into ${m.dir}\\.$`,'m'));
 assert.match(latest.stdout,new RegExp(`^gtmworks v1\\.10\\.0: ${ref('v1.10.0').replace(/[.]/g,'\\.')}$`,'m'));
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.10.0/install.sh'),'utf8'));
 assert.deepEqual(m.installer(),[`${hex('c')} `]);
 // The install script's own last line (the setup link or address) stays the last line.
 assert.equal(latest.stdout.trim().split('\n').at(-1),'gtmworks is ready: http://localhost:3000/sign-in');
 // Nothing is left of the download.
 assert.deepEqual(readdirSync(m.dir).filter(name=>name.startsWith('.gtmworks-download')),[]);

 for(const [args,folder] of [[['--version','v1.2.3','--dir','elsewhere'],join(m.work,'elsewhere')],[['--version=v1.3.0',`--dir=${join(m.root,'abs')}`],join(m.root,'abs')]]) {
  m.clear();
  // The install before was removed with its data (compose down -v): one machine runs one install.
  rmSync(m.env.DB_FILE,{force:true});
  ok(m.line(args),args.join(' '));
  const tag=args[0].includes('=')?args[0].split('=')[1]:args[1];
  assert.doesNotMatch(m.curl(),/api\.github\.com/,'a named version reads no list');
  assert.match(m.curl(),new RegExp(`/releases/download/${tag.replace(/[.]/g,'\\.')}/install\\.sh`));
  assert.equal(readFileSync(join(folder,'.gtmworks-version'),'utf8'),`${tag}\n`);
  // The command runs the copy in the folder it was installed into.
  assert.match(readFileSync(join(m.home,'.local/bin/gtmworks'),'utf8'),new RegExp(`exec sh '${folder}'/gtmworks\\.sh --command --dir '${folder}' "\\$@"`));
 }
 // No published release: a plain message, not a guess.
 const none=machine(t,{list:['nightly']});
 const refused=none.line();
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/No gtmworks release is published yet/);
});

test('--channel main installs the main image by its digest, with the two files written from inside that image', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 const docker=m.docker();
 assert.match(docker,new RegExp(`^pull ghcr\\.io/${repo}:main$`,'m'));
 // The main image names the work sandbox image built from its own commit (#392), so no sandbox is pulled by the
 // `:main` tag, which another main build may have moved, and the install script pins the one the image names.
 assert.doesNotMatch(docker,new RegExp(`^pull ghcr\\.io/${repo}-sandbox`,'m'));
 assert.match(docker,new RegExp(`^run --rm --user \\d+:\\d+ -v ${m.dir}/\\.gtmworks-download\\.\\w+:/out -w /app/release-source ${mainRef.replace(/[.]/g,'\\.')} node scripts/release-assets\\.mjs ${mainRef.replace(/[.]/g,'\\.')} /out$`,'m'));
 assert.equal(m.curl().includes('releases'),false);
 assert.match(m.file('install.sh'),new RegExp(`^release_image=${mainRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(m.file('install.sh'),new RegExp(`^sandbox_image=${mainSandboxRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.equal(m.file('.gtmworks-version'),'main\n');
 // A repair keeps the main build it runs: moving to a newer one is an update, which backs up first.
 m.clear();
 ok(m.line());
 assert.doesNotMatch(m.docker(),/^pull /m);
});

test('the main image holds what --channel main runs, and release-assets.mjs writes the two files from it', t => {
 const dockerfile=readFileSync('Dockerfile','utf8');
 assert.match(dockerfile,/^COPY --from=build --chown=node:node \/app\/docker-compose\.install\.yml \.\/release-source\/$/m);
 assert.match(dockerfile,/^COPY --from=build --chown=node:node \/app\/scripts\/install\.sh \/app\/scripts\/get\.sh \/app\/scripts\/release-assets\.mjs \/app\/scripts\/engine-template\.yml \/app\/scripts\/engine-managed\.yml \/app\/scripts\/engine-managed\.env \/app\/scripts\/engine-listener-address\.py \/app\/scripts\/engine-listener-address\.sh \/app\/scripts\/engine-ssh-sync-files\.sh \/app\/scripts\/engine-codex-accounts\.sh \/app\/scripts\/engine-pool-order\.sh \/app\/scripts\/engine-dashboard-theme\.yaml \/app\/scripts\/engine-dashboard-theme\.sh \.\/release-source\/scripts\/$/m);
 // /app/release-source laid out as the image holds it, run as get.sh runs it there.
 const source=mkdtempSync(join(tmpdir(),'gtmworks-release-source-'));
 t.after(()=>rmSync(source,{recursive:true,force:true}));
 mkdirSync(join(source,'scripts'));
 cpSync('docker-compose.install.yml',join(source,'docker-compose.install.yml'));
 for(const file of ['install.sh','release-assets.mjs','engine-template.yml','engine-managed.yml','engine-managed.env','engine-listener-address.py','engine-listener-address.sh','engine-ssh-sync-files.sh','engine-codex-accounts.sh','engine-pool-order.sh','engine-dashboard-theme.yaml','engine-dashboard-theme.sh']) cpSync(join('scripts',file),join(source,'scripts',file));
 // The release workflow builds the sandbox image first and the main image records it (Dockerfile, sandbox-image), so the
 // two arguments get.sh passes, also the command of an install from before the work sandbox, pin that sandbox (#392).
 assert.match(dockerfile,/^RUN if \[ -n "\$GTMWORKS_SANDBOX_IMAGE" \]; then printf '%s\\n' "\$GTMWORKS_SANDBOX_IMAGE" > \.\/release-source\/sandbox-image; fi$/m);
 writeFileSync(join(source,'sandbox-image'),`${mainSandboxRef}\n`);
 // The Plan board Add-on's image the release workflow pinned for that build (#1546) is beside it the same way: without it
 // the build writes no install files.
 assert.match(dockerfile,/^RUN if \[ -n "\$GTMWORKS_PLAN_BOARD_IMAGE" \]; then printf '%s\\n' "\$GTMWORKS_PLAN_BOARD_IMAGE" > \.\/release-source\/plan-board-image; fi$/m);
 const unpinned=spawnSync(process.execPath,['scripts/release-assets.mjs',mainRef,join(source,'out')],{cwd:source,encoding:'utf8'});
 assert.equal(unpinned.status,2,unpinned.stderr);
 const mainPlanBoardRef=`ghcr.io/${repo}-plan-board:0.1.0@sha256:${'c'.repeat(64)}`;
 writeFileSync(join(source,'plan-board-image'),`${mainPlanBoardRef}\n`);
 const result=spawnSync(process.execPath,['scripts/release-assets.mjs',mainRef,join(source,'out')],{cwd:source,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.match(readFileSync(join(source,'out/docker-compose.install.yml'),'utf8'),new RegExp(`image: ${mainPlanBoardRef.replace(/[.]/g,'\\.')}`));
 assert.match(readFileSync(join(source,'out/install.sh'),'utf8'),new RegExp(`^release_image=${mainRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(readFileSync(join(source,'out/install.sh'),'utf8'),new RegExp(`^sandbox_image=${mainSandboxRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(readFileSync(join(source,'out/docker-compose.install.yml'),'utf8'),new RegExp(`image: ${mainRef.replace(/[.]/g,'\\.')}`));
});

test('missing Docker, or Docker Compose older than v2.20: a plain message naming what to install, nothing changed', t => {
 const missing=machine(t,{docker:false});
 const noDocker=missing.line();
 assert.equal(noDocker.status,1);
 assert.match(noDocker.stderr,/needs Docker, which is not installed/);
 assert.match(noDocker.stderr,/Install Docker Engine \(https:\/\/docs\.docker\.com\/engine\/install\/\)/);
 assert.match(noDocker.stderr,/Nothing was changed\./);
 assert.deepEqual(readdirSync(missing.home),[]);
 assert.equal(missing.curl(),'');
 const m=machine(t);
 for(const [extra,found] of [[{COMPOSE_VERSION:'2.19.1'},'2\\.19\\.1'],[{COMPOSE_VERSION:'v1.29.2'},'1\\.29\\.2'],[{COMPOSE_MISSING:'1'},'none']]) {
  m.clear();
  const old=m.line([],{extra});
  assert.equal(old.status,1,JSON.stringify(extra));
  assert.match(old.stderr,new RegExp(`needs Docker Compose v2\\.20 or newer \\(the docker compose plugin\\); this machine has ${found}\\.`));
  assert.match(old.stderr,/docs\.docker\.com\/compose\/install/);
  assert.match(old.stderr,/Nothing was changed\./);
  assert.deepEqual(readdirSync(m.home),[]);
  assert.equal(m.curl(),'');
 }
 const unreachable=m.line([],{extra:{INFO_EXIT:'1'}});
 assert.equal(unreachable.status,1);
 assert.match(unreachable.stderr,/cannot reach it/);
 assert.deepEqual(readdirSync(m.home),[]);
 // flock is how one update at a time on this machine is kept: a machine without it is told what to install.
 const withoutFlock=join(m.root,'tools-without-flock');
 mkdirSync(withoutFlock);
 for(const name of readdirSync(tools)) if(name!=='flock') symlinkSync(join(tools,name),join(withoutFlock,name));
 m.clear();
 const noFlock=m.line([],{extra:{PATH:`${join(m.root,'bin')}:${withoutFlock}`}});
 assert.equal(noFlock.status,1);
 assert.match(noFlock.stderr,/needs flock/);
 assert.match(noFlock.stderr,/Nothing was changed\./);
 assert.deepEqual(readdirSync(m.home),[]);
 assert.equal(m.curl(),'');
 // Versions that pass reach the next check: there is no install to report on yet.
 for(const version of ['2.20.0','v2.20.0','2.29.1-desktop.1','3.0.0']) {
  const passed=m.line(['status'],{extra:{COMPOSE_VERSION:version}});
  assert.equal(passed.status,1,version);
  assert.match(passed.stderr,/There is no gtmworks install in/,version);
 }
});

test('the line adds ~/.local/bin to a shell profile only when no profile names it', t => {
 const m=machine(t);
 writeFileSync(join(m.home,'.bashrc'),'# my bashrc\n');
 ok(m.line());
 const pathLine='export PATH="$HOME/.local/bin:$PATH"';
 for(const profile of ['.profile','.bashrc']) assert.equal(readFileSync(join(m.home,profile),'utf8').split('\n').filter(line=>line===pathLine).length,1,profile);
 assert.equal(existsSync(join(m.home,'.zshrc')),false);
 // Again: nothing more is added.
 const again=m.line();
 ok(again);
 for(const profile of ['.profile','.bashrc']) assert.equal(readFileSync(join(m.home,profile),'utf8').split('\n').filter(line=>line===pathLine).length,1,profile);
 assert.match(again.stdout,/already puts ~\/\.local\/bin on the PATH/);
 // Ubuntu's own ~/.profile names it already; and a PATH that has it touches no profile at all.
 const ubuntu=machine(t);
 const stock='if [ -d "$HOME/.local/bin" ] ; then\n    PATH="$HOME/.local/bin:$PATH"\nfi\n';
 writeFileSync(join(ubuntu.home,'.profile'),stock);
 ok(ubuntu.line());
 assert.equal(readFileSync(join(ubuntu.home,'.profile'),'utf8'),stock);
 const onPath=machine(t);
 ok(onPath.line([],{extra:{PATH:`${join(onPath.home,'.local/bin')}:${onPath.env.PATH}`}}));
 assert.equal(existsSync(join(onPath.home,'.profile')),false);
 // The command it put there runs the copy kept in the install folder, which is this script.
 assert.equal(readFileSync(join(m.dir,'gtmworks.sh'),'utf8'),getText);
 ok(m.gtmworks(['status']));
});

test('the line run from a pipe takes the command from the image it installs, and run again repairs the same release', t => {
 const m=machine(t);
 ok(m.piped(['--version','v1.2.3']));
 assert.match(m.docker(),new RegExp(`^run --rm ${ref('v1.2.3').replace(/[.]/g,'\\.')} cat /app/release-source/scripts/get\\.sh$`,'m'));
 assert.doesNotMatch(m.curl(),/raw\.githubusercontent/);
 assert.equal(m.file('gtmworks.sh'),getText);
 const secrets=m.file('.env.install');
 m.clear();
 const repaired=m.piped();
 ok(repaired);
 assert.match(repaired.stdout,new RegExp(`^Repairing gtmworks v1\\.2\\.3 in ${m.dir}; its keys and data are kept\\.$`,'m'));
 assert.equal(m.file('.env.install'),secrets);
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(m.installer(),[`${hex('a')} `]);
 // Naming another release on an existing install changes nothing and names the update instead.
 m.clear();
 const other=m.piped(['--version','v1.3.0']);
 assert.equal(other.status,1);
 assert.match(other.stderr,/already runs gtmworks v1\.2\.3\. To move it to v1\.3\.0, run: gtmworks update --version v1\.3\.0\. Nothing was changed\./);
 assert.equal(m.curl()+m.installer().join(''),'');
});

test('gtmworks update backs up first, then prints the backup path and the exact command to go back', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const takenAt=m.freeze();
 const updated=m.gtmworks(['update'],{extra:{TZ:'UTC'}});
 ok(updated);
 const archive=join(m.dir,'backups/gtmworks-test.tgz');
 // The previous release's installer backs up; the new release's installer updates.
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('c')} update`]);
 assert.match(m.docker(),new RegExp(`^pull ${ref('v1.10.0').replace(/[.]/g,'\\.')}$`,'m'));
 const lines=updated.stdout.trim().split('\n');
 assert.ok(lines.includes(`Digest: sha256:${hex('c')}`));
 assert.ok(lines.includes(`gtmworks v1.10.0 is running: ${ref('v1.10.0')}`));
 assert.equal(lines.at(-2),`Backup: ${archive}`);
 assert.equal(lines.at(-1),`To go back to v1.2.3, with the data of the backup taken at ${utc(takenAt)}: gtmworks restore '${archive}' --version v1.2.3`);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.10.0/install.sh'),'utf8'));
 // No source archive: only the two release files are downloaded.
 assert.deepEqual(m.curl().split('\n').filter(url=>/download/.test(url)).map(url=>url.split('/').slice(-2).join('/')),['v1.10.0/docker-compose.install.yml','v1.10.0/install.sh']);
 // Already on it: nothing to update, nothing backed up.
 m.clear();
 const same=m.gtmworks(['update']);
 ok(same);
 assert.match(same.stdout,/already runs/);
 assert.deepEqual(m.installer(),[]);
});

// #437: the command an install keeps is the get.sh of the build it runs, so a command added later reaches it on update.
const olderCommand=getText.replace(/^ +elif \[ "\$operation" = sign-in \][^\n]*\n/m,'');
test('gtmworks update replaces an older gtmworks command with the one the new release carries', t => {
 assert.notEqual(olderCommand,getText,'the older copy knows no sign-in');
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 writeFileSync(join(m.dir,'gtmworks.sh'),olderCommand);
 assert.match(m.gtmworks(['sign-in','claude']).stderr,/^Unexpected argument: claude$/m);
 ok(m.gtmworks(['update']));
 assert.equal(m.file('gtmworks.sh'),getText);
 const signIn=m.gtmworks(['sign-in','claude']);
 assert.equal(signIn.status,2);
 assert.match(signIn.stderr,/^gtmworks sign-in claude needs --company <id-or-name>\.$/m);
 // Already on the latest release: the command is still made to match it.
 writeFileSync(join(m.dir,'gtmworks.sh'),olderCommand);
 ok(m.gtmworks(['update']));
 assert.equal(m.file('gtmworks.sh'),getText);
});

test('a release image without its get.sh: the command comes from the release tag, or main for a main build', t => {
 const m=machine(t);
 writeFileSync(join(m.env.FIXTURE,'raw/v1.2.3'),getText+'# v1.2.3\n');
 ok(m.line(['--version','v1.2.3'],{extra:{IMAGE_WITHOUT_GET:'1'}}));
 assert.match(m.curl(),new RegExp(`^https://raw\\.githubusercontent\\.com/${repo}/v1\\.2\\.3/scripts/get\\.sh$`,'m'));
 assert.equal(m.file('gtmworks.sh'),getText+'# v1.2.3\n');
 m.clear();
 ok(m.gtmworks(['update','--channel','main'],{extra:{IMAGE_WITHOUT_GET:'1'}}));
 assert.match(m.curl(),new RegExp(`^https://raw\\.githubusercontent\\.com/${repo}/main/scripts/get\\.sh$`,'m'));
 assert.equal(m.file('gtmworks.sh'),getText);
});

// The archives gtmworks named in a backups folder, newest first, as get.sh's backup_archives lists them.
const archivesIn=backups=>readdirSync(backups).filter(name=>/^gtmworks-\d{8}T\d{6}Z-\d+\.tgz$/.test(name)).sort().reverse();
// An archive name of $offset hours ago, as the real installer names one (gtmworks-<UTC time>Z-<pid>.tgz).
const archiveAt=(hours,pid=1)=>`gtmworks-${new Date(Date.now()-hours*3600000).toISOString().replace(/[-:]/g,'').slice(0,15)}Z-${pid}.tgz`;
// Fifteen archives one every five hours, as the server's folder held on 2026-12-17 (#3676), a file the owner put there,
// and a renamed copy, which starts like an archive but whose suffix is not the process id gtmworks wrote.
const fifteenArchives=m=>{
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const old=Array.from({length:15},(_,i)=>archiveAt(5*(i+1)));
 for(const name of old) writeFileSync(join(backups,name),'old');
 writeFileSync(join(backups,'notes.txt'),'mine');
 const renamed=`${archiveAt(200).slice(0,-4)}-manual-copy.tgz`;
 writeFileSync(join(backups,renamed),'mine');
 return {backups,old,renamed};
};

test('every update backup keeps the newest three archives gtmworks named, whatever the free space, and leaves other files alone', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old,renamed}=fifteenArchives(m);
 const made=archiveAt(0,4242);
 ok(m.gtmworks(['update'],{extra:{BACKUP_NAME:made}}));
 // The disk has room (no df stand-in answers short), and still only three stay: the one just made and the two newest.
 assert.deepEqual(archivesIn(backups),[made,old[0],old[1]]);
 assert.ok(existsSync(join(backups,'notes.txt')),'a file gtmworks did not make is untouched');
 assert.ok(existsSync(join(backups,renamed)),'a renamed copy is not pruned');
});

test('the number of archives kept is the install setting GTMWORKS_BACKUP_KEEP, and never fewer than one', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 writeFileSync(join(m.dir,'.env.install'),`${m.file('.env.install')}GTMWORKS_BACKUP_KEEP=5\n`);
 const made=archiveAt(0,4242);
 ok(m.gtmworks(['update'],{extra:{BACKUP_NAME:made}}));
 assert.deepEqual(archivesIn(backups),[made,...old.slice(0,4)]);
 // A count of none would remove the archive just made: gtmworks keeps one and says why.
 writeFileSync(join(m.dir,'.env.install'),m.file('.env.install').replace(/^GTMWORKS_BACKUP_KEEP=5$/m,'GTMWORKS_BACKUP_KEEP=0'));
 const next=archiveAt(-1,4243);
 const backup=m.gtmworks(['backup'],{extra:{BACKUP_NAME:next}});
 ok(backup);
 assert.match(backup.stderr,/The setting GTMWORKS_BACKUP_KEEP in .*\.env\.install keeps no archive, so gtmworks keeps 1\./);
 assert.deepEqual(archivesIn(backups),[next]);
});

test('a failed backup removes no archive', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 const failed=m.gtmworks(['update'],{extra:{BACKUP_LEFT_STOPPED:'1'}});
 assert.equal(failed.status,1,failed.stdout);
 assert.deepEqual(archivesIn(backups),old,'every archive stays when the backup fails');
 const failedBackup=m.gtmworks(['backup'],{extra:{BACKUP_LEFT_STOPPED:'1'}});
 assert.equal(failedBackup.status,1,failedBackup.stdout);
 assert.deepEqual(archivesIn(backups),old,'gtmworks backup that fails removes nothing either');
});

test('gtmworks backup keeps the fixed number in backups/, and never prunes a destination a person names', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 const elsewhere=join(m.root,'elsewhere');
 mkdirSync(elsewhere,{recursive:true});
 for(const name of old) writeFileSync(join(elsewhere,name),'old');
 ok(m.gtmworks(['backup',elsewhere],{extra:{BACKUP_NAME:archiveAt(0,4241)}}));
 assert.equal(archivesIn(elsewhere).length,16,'a destination a person names keeps every archive');
 assert.deepEqual(archivesIn(backups),old,'a backup elsewhere does not prune backups/');
 // The archive the backup made stays even when its name sorts older than the three newest (a clock set back).
 const made=archiveAt(100,4242);
 ok(m.gtmworks(['backup'],{extra:{BACKUP_NAME:made}}));
 assert.deepEqual(archivesIn(backups).sort(),[old[0],old[1],old[2],made].sort());
});

test('a restore keeps the archive it names and the safety backup it made, beside the newest three', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 const restoring=old[10];
 const made=archiveAt(0,4242);
 ok(m.gtmworks(['restore',join(backups,restoring),'--version','v1.2.3','--yes'],{extra:{BACKUP_NAME:made}}));
 assert.deepEqual(archivesIn(backups),[made,old[0],old[1],restoring]);
});

test('a backup with less than twice the last archive free stops before changing anything', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const today=new Date().toISOString().slice(0,10).replaceAll('-','');
 writeFileSync(join(backups,`gtmworks-${today}T000000Z-1.tgz`),Buffer.alloc(1024*1024));
 // The backup disk has room, but the archive is written in the install folder first, which has none: the update must
 // still refuse before anything stops.
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\necho "Filesystem 1024-blocks Used Available Capacity Mounted on"\ncase "$2" in */backups) echo "fake 1000000 1 100000 1% /";; *) echo "fake 1000000 1 0 100% /";; esac\n',{mode:0o755});
 m.clear();
 const failed=m.gtmworks(['update']);
 assert.equal(failed.status,1,failed.stdout);
 assert.match(failed.stderr,/Not enough free space in .*\/backups for the backup: it needs about 2097152 bytes/);
 assert.match(failed.stderr,/Nothing was changed\./);
 assert.deepEqual(m.installer(),[],'no backup and no update ran');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(backups,`gtmworks-${today}T000000Z-1.tgz`)),true,'the last archive stays');
});

test('a restore keeps the old archive it names, even through a symlink, when the backup prunes for space', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const day=offset=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10).replaceAll('-','');
 // Twelve older archives: the three newest survive retention, so the oldest would be pruned.
 for(let age=10;age<=21;age++) writeFileSync(join(backups,`gtmworks-${day(age)}T000000Z-100.tgz`),'old');
 const target=join(backups,`gtmworks-${day(21)}T000000Z-100.tgz`);
 const restoring=join(backups,'latest.tgz');
 symlinkSync(target,restoring);
 // No free space: the restore's own safety backup prunes first, and the archive it is restoring is old enough to go.
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 0 100%% /\\n"\n',{mode:0o755});
 m.clear();
 const failed=m.gtmworks(['restore',restoring,'--version','v1.2.3','--yes']);
 assert.equal(failed.status,1,failed.stdout);
 assert.match(failed.stderr,/Not enough free space in .*\/backups/);
 assert.equal(existsSync(target),true,'the archive the restore names through its symlink is never pruned');
 assert.equal(existsSync(join(backups,`gtmworks-${day(20)}T000000Z-100.tgz`)),false,'an older archive outside retention is pruned');
 assert.deepEqual(m.installer(),[],'no backup and no restore ran');
});

test('a space check that cannot read one folder skips instead of pruning and refusing', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const today=new Date().toISOString().slice(0,10).replaceAll('-','');
 writeFileSync(join(backups,`gtmworks-${today}T000000Z-1.tgz`),'old');
 // The backup folder answers nothing (a stale network mount), the install folder answers zero: one unreadable value
 // skips the check rather than pruning and then refusing with an empty size.
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\ncase "$2" in */backups) echo "df: stale mount" >&2; exit 1;; *) echo "Filesystem 1024-blocks Used Available Capacity Mounted on"; echo "fake 1000000 1 0 100% /";; esac\n',{mode:0o755});
 m.clear();
 const updated=m.gtmworks(['update']);
 ok(updated);
 assert.doesNotMatch(updated.stderr,/integer expression expected/);
 assert.doesNotMatch(updated.stderr,/Not enough free space/);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${backups}`,`${hex('c')} update`]);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
});

test('a fetched command that is not the gtmworks installer is refused before anything changes, and the old copy stays', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 writeFileSync(join(m.env.FIXTURE,'get',hex('c')),'<html>Not Found</html>\n');
 const kept=m.file('gtmworks.sh');
 m.clear();
 const refused=m.gtmworks(['update']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/^The gtmworks command of gtmworks v1\.10\.0 is not the gtmworks installer\. Nothing was changed\.$/m);
 assert.equal(m.file('gtmworks.sh'),kept);
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(readdirSync(m.dir).filter(name=>/^gtmworks\.sh\.|\.gtmworks-download/.test(name)),[]);
});

test('gtmworks restore --version leaves the command of the release it went back to', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const older=getText+'# v1.2.3\n';
 writeFileSync(join(m.env.FIXTURE,'get',hex('a')),older);
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(m.file('gtmworks.sh'),older);
});

test('gtmworks update --no-backup with no new migration goes back with an update, and takes no backup', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.3.0']));
 m.clear();
 const updated=m.gtmworks(['update','--version','v1.3.1','--no-backup']);
 ok(updated);
 assert.deepEqual(m.installer(),[`${hex('d')} update`]);
 assert.doesNotMatch(updated.stdout,/^Backup:/m);
 assert.equal(updated.stdout.trim().split('\n').at(-1),'To go back to v1.3.0: gtmworks update --version v1.3.0');
});

test('a second gtmworks update on this machine exits non-zero, says another update is running and changes nothing', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const files=['install.sh','docker-compose.install.yml','.env.install','.install-release','.gtmworks-version'];
 const before=files.map(name=>m.file(name));
 const archive=join(m.home,'backups/old.tgz');
 mkdirSync(join(m.home,'backups'),{recursive:true});
 writeFileSync(archive,'archive');
 // One update holds the machine's lock: the next one stops before it changes anything, whichever command it is.
 const lockFile=join(m.home,'.local/state/gtmworks/update.lock');
 const holder=spawn('sh',['-c',`exec 9>'${lockFile}'; flock -n 9 || exit 1; echo held; exec sleep 60`]);
 t.after(()=>holder.kill('SIGKILL'));
 await new Promise(resolve=>holder.stdout.once('data',resolve));
 for(const args of [['update'],['update','--no-backup'],['install'],['restore',archive,'--version','v1.3.0','--yes']]) {
  m.clear();
  const refused=m.gtmworks(args);
  assert.equal(refused.status,1,args.join(' '));
  assert.match(refused.stderr,/^Another gtmworks update, or the nightly backup, is running on this machine: wait for it to finish, then run this again\. Nothing was changed\.$/m,args.join(' '));
  assert.deepEqual(m.installer(),[],args.join(' '));
  assert.doesNotMatch(m.docker(),/^pull /m,args.join(' '));
  assert.deepEqual(files.map(name=>m.file(name)),before,args.join(' '));
 }
 // Once its holder is gone the lock is free, and the update it held up goes through.
 holder.kill('SIGKILL');
 await new Promise(resolve=>holder.once('exit',resolve));
 m.clear();
 const updated=m.gtmworks(['update','--version','v1.3.1']);
 ok(updated);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('d')} update`]);
});

test('gtmworks update refuses a release older than the data and changes nothing', t => {
 const m=machine(t);
 ok(m.line());
 const before=['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name));
 m.clear();
 const refused=m.gtmworks(['update','--version','v1.3.0']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/gtmworks v1\.3\.0 is older than the data in .*: a later release applied migrations that v1\.3\.0 does not carry \(003\.sql\)\. Nothing was changed\./);
 assert.match(refused.stderr,/gtmworks restore <archive> --version v1\.3\.0/);
 assert.deepEqual(m.installer(),[],'no backup and no update ran');
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name)),before);
 assert.deepEqual(readdirSync(m.dir).filter(name=>name.startsWith('.gtmworks-download')||name==='backups'),[]);
});

test('a release older than a Plan board Add-on migration the data applied is refused, so going back takes the backup (#1790)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.3.2']));
 // The Plan board ran its own migrations after the install: the data is newer than v1.3.1's Add-on, whose image does not
 // carry 0014, though the two releases' own migrations are the same (#1790).
 writeFileSync(m.env.ADDON_FILE,'0001_boards.sql\n0014_files.sql\n');
 const before=['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name));
 m.clear();
 const refused=m.gtmworks(['update','--version','v1.3.1']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/gtmworks v1\.3\.1 is older than the data in .*: a later release applied migrations that v1\.3\.1 does not carry \(plan-board\/0014_files\.sql\)\. Nothing was changed\./);
 assert.match(refused.stderr,/gtmworks restore <archive> --version v1\.3\.1/);
 assert.deepEqual(m.installer(),[],'no backup and no update ran');
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name)),before);
});

test('a failed update puts the previous release back when its migrations rolled back, and exits non-zero', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const failed=m.gtmworks(['update','--version','v1.3.0'],{extra:{FAIL_REF:ref('v1.3.0')}});
 assert.equal(failed.status,3,failed.stderr);
 assert.match(failed.stdout,/Applying migration: 999_failure\.sql/);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('b')} update`,`${hex('a')} update`]);
 assert.match(failed.stderr,/gtmworks v1\.2\.3 keeps serving, on its own files again\./);
 assert.match(failed.stderr,/^Backup: .*gtmworks-test\.tgz$/m);
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.2.3/install.sh'),'utf8'));
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false,'a confirmed rollback leaves no update to finish');
 // Migrations that were applied before the failure stay with the files they belong to.
 m.clear();
 const applied=m.gtmworks(['update','--version','v1.3.0','--no-backup'],{extra:{FAIL_REF:ref('v1.3.0'),FAIL_AFTER_MIGRATE:'1'}});
 assert.equal(applied.status,3);
 assert.deepEqual(m.installer(),[`${hex('b')} update`]);
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.3.0/install.sh'),'utf8'));
 // The data may now be v1.3.0's: the install is recorded as v1.3.0, so the advised command finishes v1.3.0 and never
 // puts v1.2.3 back on it.
 assert.equal(m.file('.gtmworks-version'),'v1.3.0\n');
 const advised=applied.stderr.match(/run (gtmworks [^\n]*?) to finish it\./);
 assert.ok(advised,applied.stderr);
 m.clear();
 const finished=m.gtmworks(advised[1].split(' ').slice(1));
 ok(finished,advised[1]);
 assert.match(finished.stdout,/^Repairing gtmworks v1\.3\.0 in /m);
 assert.deepEqual(m.installer(),[`${hex('b')} `]);
 assert.equal(m.file('.install-release'),`${ref('v1.3.0')}\n`);
 assert.equal(m.file('.gtmworks-version'),'v1.3.0\n');
 // Files that are not the running release's are repaired before any update.
 m.clear();
 rmSync(join(m.dir,'.install-release'));
 const unfinished=m.gtmworks(['update']);
 assert.equal(unfinished.status,1);
 assert.match(unfinished.stderr,/an install or update did not finish\. Repair it first with: gtmworks install/);
 assert.deepEqual(m.installer(),[]);
});

test('when putting the previous release back does not finish, gtmworks install restores it on its own files', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const failed=m.gtmworks(['update','--version','v1.3.0'],{extra:{FAIL_REF:ref('v1.3.0'),PUT_BACK_FAIL_REF:ref('v1.2.3')}});
 assert.equal(failed.status,3);
 assert.match(failed.stderr,/api\/health returned 503\n[^]*Putting the previous release's files back did not finish: run gtmworks install\./);
 // The record still names v1.2.3, no update is pending, and the files are v1.2.3's; only .install-release is gone.
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending'))||existsSync(join(m.dir,'.gtmworks-pending.d')),false);
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.2.3/install.sh'),'utf8'));
 assert.equal(m.file('.install-release'),'');
 m.clear();
 const repaired=m.gtmworks(['install']);
 ok(repaired);
 assert.match(repaired.stdout,/^Repairing gtmworks v1\.2\.3 in /m);
 assert.deepEqual(m.installer(),[`${hex('a')} `]);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
});

test('an update the machine stopped right after its migrations is finished by gtmworks install', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const stopped=m.gtmworks(['update'],{extra:{DIE_REF:ref('v1.10.0')}});
 assert.equal(stopped.signal,'SIGKILL',stopped.stderr);
 // The record still names v1.2.3; the data is v1.10.0's; .install-release is gone.
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(m.file('.install-release'),'');
 // The installer was cut off too: its lock file stays, held by no process, so it cannot block the next run.
 assert.equal(existsSync(join(m.dir,'.install.lock')),true,'the killed installer left its lock file');
 const update=m.gtmworks(['update']);
 assert.equal(update.status,1);
 assert.match(update.stderr,/Repair it first with: gtmworks install/);
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/An update to gtmworks v1\.10\.0 did not finish: run gtmworks install to finish it\./);
 m.clear();
 const finished=m.gtmworks(['install']);
 ok(finished);
 assert.match(finished.stdout,/^Finishing the update of .* to gtmworks v1\.10\.0, which did not finish; its keys and data are kept\.$/m);
 assert.doesNotMatch(finished.stderr,/Another install is running|Taking over/);
 assert.equal(existsSync(join(m.dir,'.install-lock')),false);
 assert.deepEqual(m.installer(),[`${hex('c')} `]);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false);
});

test('a first install the machine stopped in is finished with the build it began with, not one chosen again now', t => {
 const m=machine(t);
 // The target and its two files are recorded before the installer runs, so a first install cut off after its migrations
 // is finished from them, even after main has moved on.
 const stopped=m.line(['--channel','main'],{extra:{DIE_REF:mainRef}});
 assert.equal(stopped.signal,'SIGKILL',stopped.stderr);
 assert.equal(m.file('.gtmworks-version'),'','the installer stopped before it could be recorded after the run');
 assert.equal(m.file('.gtmworks-pending'),`main@sha256:${mainHex}\n`);
 assert.equal(m.file('.gtmworks-pending.d/install.sh'),readFileSync(join(m.env.FIXTURE,'template-install.sh'),'utf8').replaceAll('@REF@',mainRef).replaceAll('@SANDBOX@',mainSandboxRef).replaceAll('@ALPINE@',alpineRef));
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 m.clear();
 const finished=m.line([],{extra:{MAIN_HEX:newer}});
 ok(finished);
 assert.match(finished.stdout,/^Finishing the update of .* to gtmworks main@sha256:/m);
 assert.deepEqual(m.installer(),[`${mainHex} `],'the build it began with ran, not the one main names now');
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending'))||existsSync(join(m.dir,'.gtmworks-pending.d')),false);
});

test('an update to a main build cut off before or between the swap of its two files is finished with that build', t => {
 for(const cut of ['docker-compose.install.yml','install.sh']) {
  const m=machine(t);
  ok(m.line(['--channel','main']));
  const newer=hex('9'), newest=hex('6');
  for(const build of [newer,newest]) writeFileSync(join(m.env.FIXTURE,'migrations',build),'001.sql\n002.sql\n003.sql\n004.sql\n');
  const newerRef=`ghcr.io/${repo}:main@sha256:${newer}`;
  m.clear();
  const stopped=m.gtmworks(['update'],{extra:{MAIN_HEX:newer,CUT_BEFORE:cut}});
  assert.equal(stopped.signal,'SIGKILL',`${cut}: ${stopped.stderr}`);
  assert.equal(m.file('.gtmworks-pending'),`main@sha256:${newer}\n`,cut);
  // Main has moved on again by the time the install is finished: it finishes the build the update was moving to.
  m.clear();
  const finished=m.gtmworks(['install'],{extra:{MAIN_HEX:newest}});
  ok(finished,cut);
  assert.deepEqual(m.installer(),[`${newer} `],cut);
  assert.equal(m.file('.install-release'),`${newerRef}\n`,cut);
  for(const file of ['install.sh','docker-compose.install.yml']) assert.match(m.file(file),new RegExp(newer),`${cut}: ${file}`);
  assert.equal(m.file('.gtmworks-version'),'main\n',cut);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pending'))||existsSync(join(m.dir,'.gtmworks-pending.d')),false,cut);
 }
});

test('an old folder whose data was removed is refused once another folder made the data anew, keys or not', t => {
 const m=machine(t);
 ok(m.line());
 const other=join(m.root,'other');
 // The first install removed with its data (down -v); another made in its own folder, then stopped with its data kept.
 rmSync(m.env.DB_FILE);
 ok(m.line(['--dir',other]));
 const before=['.env.install','install.sh','.install-release','.gtmworks-version'].map(name=>m.file(name));
 m.clear();
 const back=m.line();
 assert.equal(back.status,1);
 assert.match(back.stderr,new RegExp(`already holds gtmworks data \\(the volume gtmworks-install_database\\), made by the install in ${other}, and its keys are in that install's \\.env\\.install, not in ${m.dir}\\. .*--dir ${other}\\..*Nothing was changed\\.`));
 assert.equal(m.curl()+m.installer().join(''),'');
 assert.deepEqual(['.env.install','install.sh','.install-release','.gtmworks-version'].map(name=>m.file(name)),before);
 const update=m.spawnIn(['sh',join(m.dir,'gtmworks.sh'),'--command','--dir',m.dir,'update']);
 assert.equal(update.status,1);
 assert.match(update.stderr,/already holds gtmworks data/);
 // With its mark gone too it is still not the recorded maker.
 rmSync(join(m.dir,'.gtmworks-data'));
 assert.match(m.line().stderr,/made by the install in /);
 // The folder that made the data repairs, with its mark or, from before the mark, as the recorded maker.
 ok(m.line(['--dir',other]));
 rmSync(join(other,'.gtmworks-data'));
 ok(m.line(['--dir',other]));
 assert.ok(existsSync(join(other,'.gtmworks-data')),'a repair marks the data again');
});

test('a folder without the keys of the gtmworks data on this machine is refused, naming the folder that has them', t => {
 const m=machine(t);
 ok(m.line());
 const other=join(m.root,'other');
 m.clear();
 // The first install's containers are gone (compose down), its data volume is not.
 const refused=m.line(['--dir',other]);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,new RegExp(`already holds gtmworks data \\(the volume gtmworks-install_database\\), made by the install in ${m.dir}, .*run the line again with --dir ${m.dir}\\..*Nothing was changed\\.`));
 assert.equal(existsSync(other),false);
 assert.equal(m.curl()+m.installer().join(''),'');
 // Its own folder, keys gone, is refused too; once the data is removed, a new folder installs.
 rmSync(join(m.dir,'.env.install'));
 assert.match(m.line().stderr,/already holds gtmworks data .*not in /);
 rmSync(m.env.DB_FILE);
 ok(m.line(['--dir',other]));
 assert.equal(readFileSync(join(m.home,'.local/state/gtmworks/install-dir'),'utf8'),`${other}\n`);
});

test('a main install goes back to the exact main build it ran, by its digest and its kept files', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 const newer=hex('9'), migrating=hex('8');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 writeFileSync(join(m.env.FIXTURE,'migrations',migrating),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 // A newer main build with no new migration: the go-back is an update to the build before, by digest.
 m.clear();
 const updated=m.gtmworks(['update'],{extra:{MAIN_HEX:newer}});
 ok(updated);
 assert.equal(updated.stdout.trim().split('\n').at(-1),`To go back to main@sha256:${mainHex}: gtmworks update --version main@sha256:${mainHex}`);
 assert.equal(m.file(`.gtmworks-main/${mainHex}/install.sh`),readFileSync(join(m.env.FIXTURE,'template-install.sh'),'utf8').replaceAll('@REF@',mainRef).replaceAll('@SANDBOX@',mainSandboxRef).replaceAll('@ALPINE@',alpineRef));
 m.clear();
 // main has moved on (MAIN_HEX is still the newer build): the command goes back to the exact one before.
 ok(m.gtmworks(updated.stdout.trim().split('\n').at(-1).split(': gtmworks ')[1].split(' '),{extra:{MAIN_HEX:newer}}));
 assert.deepEqual(m.installer(),[`${newer} backup ${join(m.dir,'backups')}`,`${mainHex} update`]);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 // A newer main build that migrates: the go-back restores the backup with the build before, named by digest.
 m.clear();
 const takenAt=m.freeze();
 const migrated=m.gtmworks(['update'],{extra:{MAIN_HEX:migrating,TZ:'UTC'}});
 ok(migrated);
 const archive=join(m.dir,'backups/gtmworks-test.tgz');
 assert.equal(migrated.stdout.trim().split('\n').at(-1),`To go back to main@sha256:${mainHex}, with the data of the backup taken at ${utc(takenAt)}: gtmworks restore '${archive}' --version main@sha256:${mainHex}`);
 assert.doesNotMatch(migrated.stdout,/vX\.Y\.Z/);
 m.clear();
 ok(m.gtmworks(['restore',archive,'--version',`main@sha256:${mainHex}`,'--yes'],{extra:{MAIN_HEX:migrating}}));
 assert.deepEqual(m.installer().slice(1),[`${mainHex} `,`${mainHex} restore ${archive}`,`${mainHex} update`]);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 // A build whose files were not kept cannot be named.
 const unknown=m.gtmworks(['update','--version',`main@sha256:${hex('7')}`]);
 assert.equal(unknown.status,1);
 assert.match(unknown.stderr,/are not kept in .*Nothing was changed\./);
});

// #1222: the move to the organization is done (#1218), so an install on main pulls the repository's own image path and
// no other. Each build's time is a fixture file.
const built=(m,hexes)=>{ mkdirSync(join(m.env.FIXTURE,'built'),{recursive:true}); for(const [build,at] of Object.entries(hexes)) writeFileSync(join(m.env.FIXTURE,'built',build),`${at}\n`); };
const mainPulls=m=>m.docker().split('\n').filter(line=>/^pull \S+:main$/.test(line));

test('an install on main pulls the repository\'s own image path and no other, to install and to update', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 assert.deepEqual(mainPulls(m),[`pull ghcr.io/${repo}:main`]);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 built(m,{[mainHex]:'2026-12-01T10:00:00.5Z',[newer]:'2026-12-02T10:00:00Z'});
 m.clear();
 const updated=m.gtmworks(['update'],{extra:{MAIN_HEX:newer}});
 ok(updated);
 assert.deepEqual(mainPulls(m),[`pull ghcr.io/${repo}:main`]);
 assert.match(updated.stdout,new RegExp(`^Pulling the newest main build: ghcr\\.io/${repo}:main$`,'m'));
 assert.equal(m.file('.install-release'),`ghcr.io/${repo}:main@sha256:${newer}\n`);
});

test('an install made before the move, recorded under the owner it came from, updates from the repository\'s own path and never to an older build', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 // The install as a main build of the earlier owner left it: its record and its install script name that owner's path.
 const before=`ghcr.io/an-earlier-owner/gtmworks:main@sha256:${mainHex}`;
 writeFileSync(join(m.dir,'.install-release'),`${before}\n`);
 writeFileSync(join(m.dir,'install.sh'),m.file('install.sh').replace(/^release_image=.*$/m,`release_image=${before}`));
 const stale=hex('6'), newer=hex('9');
 for(const build of [stale,newer]) writeFileSync(join(m.env.FIXTURE,'migrations',build),'001.sql\n002.sql\n003.sql\n004.sql\n');
 built(m,{[stale]:'2026-11-30T23:59:59Z',[mainHex]:'2026-12-01T10:00:00Z',[newer]:'2026-12-03T09:00:00Z'});
 // The updater reports it as the main build it is, by its digest, whichever owner's path it was installed from.
 m.setRow('button=t auto=f state=requested used=');
 m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{MAIN_HEX:mainHex}}));
 assert.deepEqual(m.updates().at(-1),`current main@sha256:${mainHex}`);
 // An older build under the repository's own path is not installed over it.
 m.clear();
 const older=m.gtmworks(['update'],{extra:{MAIN_HEX:stale}});
 ok(older);
 assert.match(older.stdout,/is not newer than the one .* runs .*: nothing to update\./);
 assert.equal(m.file('.install-release'),`${before}\n`);
 assert.deepEqual(m.installer(),[],'nothing was backed up or installed');
 // A newer one is, from the repository's own path, the earlier owner's never read.
 m.clear();
 ok(m.gtmworks(['update'],{extra:{MAIN_HEX:newer}}));
 assert.deepEqual(mainPulls(m),[`pull ghcr.io/${repo}:main`]);
 assert.doesNotMatch(m.docker(),/^(pull|run)\b.*an-earlier-owner/m,'the earlier owner\'s path is pulled from nowhere');
 assert.equal(m.file('.install-release'),`ghcr.io/${repo}:main@sha256:${newer}\n`);
});

test('with its one place pointed at another owner, the installer, the updater and the files it installs name that owner', t => {
 const named={owner:'another-owner'};
 const m=machine(t);
 const stamped=join(m.root,'get.sh');
 writeFileSync(stamped,stampGet(getText,named));
 const extra={GET_SOURCE:stamped,PRESENT:'another-owner/gtmworks'};
 // The line it prints is the new owner's raw address.
 assert.ok(spawnSync('sh',[stamped,'--help'],{encoding:'utf8'}).stderr.includes('curl -fsSL https://raw.githubusercontent.com/another-owner/gtmworks/main/scripts/get.sh | sh'));
 // The updater on main reads that owner's path alone; the files it installs pin that image.
 ok(m.spawnIn(['sh',stamped,'--channel','main'],{extra}));
 assert.deepEqual(mainPulls(m),['pull ghcr.io/another-owner/gtmworks:main']);
 assert.equal(m.file('.install-release'),`ghcr.io/another-owner/gtmworks:main@sha256:${mainHex}\n`);
 assert.match(m.file('install.sh'),new RegExp(`^release_image=ghcr\\.io/another-owner/gtmworks:main@sha256:${mainHex}$`,'m'));
 assert.equal(m.file('gtmworks.sh'),readFileSync(stamped,'utf8'),'the command kept is the get.sh that names it');
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 ok(m.gtmworks(['update'],{extra:{...extra,MAIN_HEX:newer}}));
 assert.equal(m.file('.install-release'),`ghcr.io/another-owner/gtmworks:main@sha256:${newer}\n`);
 assert.doesNotMatch(m.docker(),new RegExp(repo),'the owner of lib/repository.json is named nowhere');
});

test('for a zsh user the PATH line goes in ~/.zshenv, made when missing, which every zsh reads', t => {
 const m=machine(t);
 ok(m.line([],{extra:{SHELL:'/usr/bin/zsh'}}));
 const pathLine='export PATH="$HOME/.local/bin:$PATH"';
 const count=name=>readFileSync(join(m.home,name),'utf8').split('\n').filter(line=>line===pathLine).length;
 assert.equal(count('.zshenv'),1);
 assert.equal(count('.profile'),1);
 ok(m.line([],{extra:{SHELL:'/usr/bin/zsh'}}));
 assert.equal(count('.zshenv'),1,'not added twice');
 // ZDOTDIR moves zsh's files; a bash user gets no zsh file.
 const dot=machine(t);
 mkdirSync(join(dot.home,'zdot'));
 ok(dot.line([],{extra:{SHELL:'/bin/zsh',ZDOTDIR:join(dot.home,'zdot')}}));
 assert.equal(readFileSync(join(dot.home,'zdot/.zshenv'),'utf8').includes(pathLine),true);
 const bash=machine(t);
 ok(bash.line([],{extra:{SHELL:'/bin/bash'}}));
 assert.equal(existsSync(join(bash.home,'.zshenv')),false);
});

test('a repair refuses a recorded release older than the data, and changes nothing', t => {
 const m=machine(t);
 ok(m.line());
 // The state a failed update left before: the data is v1.10.0's, the record names v1.2.3.
 writeFileSync(join(m.dir,'.gtmworks-version'),'v1.2.3\n');
 const before=['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name));
 m.clear();
 const refused=m.gtmworks(['install']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/gtmworks v1\.2\.3 is older than the data in .*\(002\.sql 003\.sql\)\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[]);
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name)),before);
});

test('an install with data and no recorded release: older is refused, another release is an update that backs up', t => {
 const m=machine(t);
 // A release installed by hand (#49): its files, its data, no .gtmworks-version.
 ok(m.line());
 rmSync(join(m.dir,'.gtmworks-version'));
 const before=['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name));
 m.clear();
 const older=m.line(['--version','v1.2.3']);
 assert.equal(older.status,1);
 assert.match(older.stderr,/gtmworks v1\.2\.3 is older than the data in .*\(002\.sql 003\.sql\)\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[]);
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name)),before);
 assert.equal(m.file('.gtmworks-version'),'');
 // A first install that did not finish (no .install-release): older is refused there too.
 rmSync(join(m.dir,'.install-release'));
 const unfinished=m.line(['--version','v1.2.3']);
 assert.equal(unfinished.status,1);
 assert.match(unfinished.stderr,/is older than the data/);
 assert.deepEqual(m.installer(),[]);

 const old=machine(t);
 ok(old.line(['--version','v1.2.3']));
 rmSync(join(old.dir,'.gtmworks-version'));
 old.clear();
 // The latest release is an update: the running release's installer backs up, the new one updates.
 const moved=old.line();
 ok(moved);
 assert.deepEqual(old.installer(),[`${hex('a')} backup ${join(old.dir,'backups')}`,`${hex('c')} update`]);
 assert.match(moved.stdout,/^Backup: .*gtmworks-test\.tgz$/m);
 assert.equal(old.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(old.file('.install-release'),`${ref('v1.10.0')}\n`);
 // The release it runs, named, is a repair that records it.
 rmSync(join(old.dir,'.gtmworks-version'));
 old.clear();
 ok(old.line(['--version','v1.10.0']));
 assert.deepEqual(old.installer(),[`${hex('c')} `]);
 assert.equal(old.file('.gtmworks-version'),'v1.10.0\n');
});

test('a second install folder is refused while another folder runs gtmworks on this machine', t => {
 const m=machine(t);
 const other=join(m.root,'first-install');
 const refused=m.line(['--dir',join(m.root,'second')],{extra:{PROJECT_DIRS:other}});
 assert.equal(refused.status,1);
 assert.match(refused.stderr,new RegExp(`gtmworks already runs from ${other} on this machine.*Nothing was changed\\.`));
 assert.equal(existsSync(join(m.root,'second')),false);
 assert.equal(m.curl(),'');
 // The one thing a refusal leaves is the lock file the next update contends on.
 assert.deepEqual(readdirSync(m.home),['.local']);
 // Its own folder, and no other: a repair goes on.
 ok(m.line());
 m.clear();
 ok(m.line([],{extra:{PROJECT_DIRS:m.dir}}));
 // The Company commands and the sign-in are refused too, as `gtmworks backup` is (#378, C5): each names a folder, and
 // one machine runs one install.
 for(const args of [['update'],['backup'],['restore','x.tgz','--version','v1.2.3','--yes'],['company','add','--name','Acme','--owner','a@example.com'],['company','list'],['sign-in','claude','--company','Acme']]) {
  writeFileSync(join(m.work,'x.tgz'),'archive');
  m.clear();
  const taken=m.gtmworks(args,{extra:{PROJECT_DIRS:`${m.dir}\n${other}`}});
  assert.equal(taken.status,1,args.join(' '));
  assert.match(taken.stderr,/already runs from/,args.join(' '));
  assert.deepEqual(m.installer(),[],args.join(' '));
 }
});

test('--channel stable on a main install is a request to move, refused with the update that does it', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 m.clear();
 const refused=m.line(['--channel','stable']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/runs gtmworks main\. To move it to the latest stable release, run: gtmworks update --channel stable\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 // On a stable install it names the channel it is on: a repair.
 const stable=machine(t);
 ok(stable.line(['--version','v1.3.0']));
 stable.clear();
 ok(stable.line(['--channel','stable']));
 assert.deepEqual(stable.installer(),[`${hex('b')} `]);
});

test('the latest release is read from every page of GitHub Releases, not only the first 100', t => {
 const m=machine(t,{list:Array.from({length:100},(_,index)=>`v0.0.${index}`)});
 writeFileSync(join(m.env.FIXTURE,'releases-2.json'),JSON.stringify([{tag_name:'v1.10.0'},{tag_name:'v1.2.3'}]));
 const latest=m.line();
 ok(latest);
 assert.match(latest.stdout,/^Installing gtmworks v1\.10\.0 into /m);
 assert.deepEqual(m.curl().split('\n').filter(url=>/api\.github\.com/.test(url)),[1,2].map(page=>`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`));
});

test('a release GitHub marks prerelease is never the latest stable one, also when it has the highest version', t => {
 // v2.0.0 has the highest version of all, but GitHub marks it a prerelease: the rule of --exclude-pre-releases.
 const m=machine(t,{list:['v1.2.3','v1.10.0','v2.0.0'],prerelease:['v2.0.0']});
 const installed=m.line();
 ok(installed);
 assert.match(installed.stdout,/^Installing gtmworks v1\.10\.0 into /m);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 // An update does not jump to it either.
 const older=machine(t,{list:['v1.2.3','v1.10.0','v2.0.0'],prerelease:['v2.0.0']});
 ok(older.line(['--version','v1.2.3']));
 older.clear();
 const updated=older.gtmworks(['update']);
 ok(updated);
 assert.match(updated.stdout,/^gtmworks v1\.10\.0 is running: /m);
 // Prereleases alone: no stable release to install, and no guess at one.
 const none=machine(t,{list:['v2.0.0'],prerelease:['v2.0.0']});
 const refused=none.line();
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/No gtmworks release is published yet/);
 assert.equal(none.file('.gtmworks-version'),'');
 // A list written on one line, as a fixture folder may hold it, is read the same way.
 const oneLine=machine(t);
 writeFileSync(join(oneLine.env.FIXTURE,'releases.json'),JSON.stringify([{tag_name:'v1.2.3',prerelease:false},{tag_name:'v1.10.0',prerelease:false},{tag_name:'v2.0.0',prerelease:true}]));
 ok(oneLine.line());
 assert.equal(oneLine.file('.gtmworks-version'),'v1.10.0\n');
});

test('gtmworks restore --version goes back: backs up the current data, makes the install anew and restores the archive', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 m.clear();
 ok(m.gtmworks(['restore',archive]));
 assert.deepEqual(m.installer(),[`${hex('c')} restore ${archive}`]);
 // A plain restore is one installer run under install.sh's own lock and holds no restore marker.
 assert.equal(m.restoreLog(),'');
 // #3168: a restore is a new history for the progress window: the install's generation is kept outside the database the
 // restore replaces, and written onto the row it brought back.
 assert.equal(m.file('.gtmworks-generation'),'1\n');
 assert.equal(m.updates().at(-1),'generation ');
 assert.equal(m.row(),'button=t auto=f state=idle used= generation=1','the restored row carries the new generation');
 m.clear();
 const back=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ADDON_MIGRATIONS:'0001_boards.sql'}});
 ok(back);
 // The go-back holds install.sh's restore marker for every one of its installer runs, and removes it at the end
 // (#378, C5): a `company add` in the middle refuses rather than be lost with the replaced data.
 assert.deepEqual(m.restoreLog().trimEnd().split('\n'),['held','held','held','held'],m.restoreLog());
 assert.equal(existsSync(join(m.dir,'.install-restore')),false,'the restore marker is removed when the go-back ends');
 // After the restore, v1.2.3's update applies its migrations the archive predates.
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${join(m.dir,'backups')}`,`${hex('a')} `,`${hex('a')} restore ${archive}`,`${hex('a')} update`]);
 // A go-back that replaces the database is the next generation of the install too.
 assert.equal(m.file('.gtmworks-generation'),'2\n');
 assert.equal(m.row(),'button=t auto=f state=idle used= generation=2');
 const docker=m.docker().split('\n');
 // The archive is read before anything stops: its entries, then the migrations its database applied.
 const firstChange=docker.findIndex(line=>/ (down|stop)$/.test(line)||/^volume rm /.test(line));
 assert.ok(docker.indexOf('run --rm -i alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -tzf -')>=0&&docker.indexOf('run --rm -i alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -tzf -')<firstChange);
 assert.ok(docker.findIndex(line=>/postgres --single/.test(line))<firstChange);
 // The archive's settings, completed and validated by v1.2.3's own tool, also before anything stops.
 const validated=docker.findIndex(line=>new RegExp(`^run --rm --env-file ${m.dir}/\\.gtmworks-download\\.\\w+/archive\\.complete ${ref('v1.2.3').replace(/[.]/g,'\\.')} node /app/install/lib/install-env\\.mjs validate complete$`).test(line));
 assert.ok(validated>=0&&validated<firstChange,'settings validated by the target release before anything stops');
 assert.ok(docker.some(line=>/ down$/.test(line)),'the stack goes down, its volumes kept by compose');
 assert.equal(docker.filter(line=>/ down /.test(line)||/-v$/.test(line)).length,0);
 assert.ok(docker.includes('volume rm gtmworks-install_database gtmworks-install_database-config gtmworks-install_files'),'the agent engine volume is kept');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.match(back.stdout,/The data from before is in .*gtmworks-test\.tgz\./);
});

// #3168: the generation a restore publishes is greater than both the number this host reached and the restored row's
// own, so a window that read the restored row first never rejects it; a publication the row did not take is kept and the
// updater finishes it without replacing the data again.
test('a restore publishes a generation greater than the restored row\'s, and keeps one the row did not take for the updater', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 // The restored history already reached 6 on another install, and this host has no generation yet: the next one is 7.
 m.setRow('button=t auto=f state=idle used= attempt=2 generation=6');
 ok(m.gtmworks(['restore',archive]));
 assert.equal(m.file('.gtmworks-generation'),'7\n');
 assert.equal(m.row(),'button=t auto=f state=idle used= attempt=2 generation=7');
 // A row that refuses the write keeps the number, and the restore says it is not recorded yet.
 m.setRow('button=t auto=f state=idle used= attempt=2 generation=7');
 const refused=m.gtmworks(['restore',archive],{extra:{GENERATION_WRITE_FAILS:'1'}});
 assert.equal(refused.status,1,refused.stdout+refused.stderr);
 assert.match(refused.stderr,/^The restore finished, but its generation could not be recorded yet: the updater records it on its next run, or run gtmworks install\.$/m);
 assert.equal(m.file('.gtmworks-generation'),'8\n');
 assert.equal(m.file('.gtmworks-generation-pending'),'8\n');
 // The updater finishes it on its next run, without replacing the data again.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.equal(existsSync(join(m.dir,'.gtmworks-generation-pending')),false);
 assert.equal(m.row(),'button=t auto=f state=idle used= attempt=2 generation=8');
 // A release from before the column has no window to tell: the file moves on, nothing waits, and the restore succeeds.
 m.setRow('button=t auto=f state=idle used= attempt=2');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['restore',archive],{extra:{GENERATION_WRITE_FAILS:'1',NO_GENERATION_COLUMN:'1'}}));
 assert.equal(m.file('.gtmworks-generation'),'9\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-generation-pending')),false);
});

// #1672: a release from before #1546 has no Plan board service, and compose removes no container of a service its file
// lacks. Going back to it, with gtmworks restore --version or by putting its two files back by hand, removes the Add-on's
// container, with its gate key and database password, as soon as the install holds that release's files; its schema,
// data and row are the database's and stay, so moving forward again starts it on the same boards.
const removed=m=>m.docker().split('\n').filter(line=>line==='rm -f id-plan-board');
test('going back to a release without the Plan board removes its container and writes nothing on its row (#1672)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.3.0']));
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const extra={ADDON_CONTAINER:'id-plan-board'};
 // A restore onto the release that runs it, and an update to another that has it, leave it running.
 m.clear(); rmSync(m.env.ADDONS_LOG,{force:true});
 ok(m.gtmworks(['restore',archive],{extra}));
 ok(m.gtmworks(['update','--version','v1.3.1'],{extra}));
 assert.equal(m.file('.gtmworks-version'),'v1.3.1\n');
 assert.deepEqual(removed(m),[]);
 const back=m.gtmworks(['restore',archive,'--version','v1.1.0','--yes'],{extra});
 ok(back);
 const docker=m.docker().split('\n');
 // Removed once the old release's files are in place, before its installer runs on the install made anew.
 assert.deepEqual(removed(m),['rm -f id-plan-board']);
 assert.ok(docker.indexOf('rm -f id-plan-board')>docker.findIndex(line=>/^volume rm /.test(line)));
 assert.match(back.stdout,/^This release has no plan-board Add-on: its container is removed; its schema, its data and its row are kept for a release that has it\.$/m);
 assert.deepEqual(m.addons(),[],'nothing is written on the Add-on\'s row');
 assert.match(m.file('docker-compose.install.yml'),/^  web:/m);
 assert.doesNotMatch(m.file('docker-compose.install.yml'),/plan-board/);
});

test('the updater removes the Plan board container an install runs after its files went back by hand to a release without it (#1672)', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const extra={ADDON_CONTAINER:'id-plan-board'};
 m.clear();
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[],'a release with the Add-on keeps it');
 // A compose file read while it is being written (here: cut short) names no service at all: nothing is judged from it.
 writeFileSync(join(m.dir,'docker-compose.install.yml'),'services:\n  db:\n');
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[],'a compose file cut short removes nothing');
 // Nor one cut between the app's service and the Add-on's, which follows it in a release's file.
 writeFileSync(join(m.dir,'docker-compose.install.yml'),readFileSync(join(m.env.FIXTURE,'v1.2.3','docker-compose.install.yml'),'utf8').replace(/  plan-board:[\s\S]*/,''));
 assert.match(m.file('docker-compose.install.yml'),/^  web:$/m);
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[],'a compose file cut short after the app removes nothing');
 // The older release's two files put back by hand, and `sh install.sh update` run: that installer knows no Add-on.
 for(const file of ['install.sh','docker-compose.install.yml']) copyFileSync(join(m.env.FIXTURE,'v1.1.0',file),join(m.dir,file));
 // While a person's update holds the update lock, the files may be mid-swap: the updater leaves the container to the next run.
 const update=await holdLock(t,join(m.home,'.local/state/gtmworks/update.lock'));
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[]);
 await update.release();
 // An updater run from a folder that does not own the install Docker runs (another folder's) removes nothing of it.
 ok(m.gtmworks(['updater'],{extra:{...extra,PROJECT_DIRS:join(m.root,'elsewhere')}}));
 assert.deepEqual(removed(m),[],'only the folder that owns the install removes its Add-on');
 ok(m.gtmworks(['updater'],{extra:{...extra,PROJECT_DIRS:m.dir}}));
 assert.deepEqual(removed(m),['rm -f id-plan-board']);
 m.clear();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(removed(m),[],'nothing left to remove');
});

test('gtmworks restore --version checks the archive and asks before it replaces anything', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const nothingChanged=(result,label)=>{
  assert.equal(result.status,1,label);
  assert.match(result.stderr,/Nothing was changed\./,label);
  assert.deepEqual(m.installer(),[],label);
  assert.doesNotMatch(m.docker(),/ down$|^volume rm |^compose .* stop/m,label);
 };
 const cases=[
  [{},[],/This replaces the data of the gtmworks install in .* with the data in .*old\.tgz, and runs gtmworks v1\.2\.3 on it\..* Run it again with --yes to go on\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\n../etc/passwd'},['--yes'],/is not a gtmworks backup: it holds an unsafe path: \.\.\/etc\/passwd\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\nhome/x'},['--yes'],/it holds an entry no backup holds: home\/x\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\n.env.install'},['--yes'],/not a complete gtmworks backup: it has no var\/lib\/storage\/\./],
  [{ENV_INVALID:'1'},['--yes'],/SUPABASE_PUBLIC_URL must equal APP_ORIGIN\n.*The settings in .*old\.tgz \(its \.env\.install\) are not valid for gtmworks v1\.2\.3, for the reason above\. Nothing was changed\./],
  [{ARCHIVE_MIGRATIONS:'001.sql 002.sql 003.sql'},['--yes'],/old\.tgz holds migrations that gtmworks v1\.2\.3 does not carry \(002\.sql 003\.sql\): a later release made it\./],
  // The Plan board Add-on's migrations count as the archive's own (#1790): a release whose Add-on image does not carry
  // one of them cannot restore it, and says so before anything stops.
  [{ARCHIVE_ADDON_MIGRATIONS:'0001_boards.sql 0014_files.sql'},['--yes'],/old\.tgz holds migrations that gtmworks v1\.2\.3 does not carry \(plan-board\/0014_files\.sql\): a later release made it\./],
  // A presence read that failed is not taken for "no Add-on": the archive is unreadable rather than restored unchecked.
  [{ARCHIVE_ADDON_UNREADABLE:'1'},['--yes'],/Could not read the migrations in .*old\.tgz\./],
  // Every Company's Engine is in the archive as one data folder per Engine under engines/ (#386), named as its folder
  // under .engines/ (its key): an Engine without its data, data without its key, or both layouts at once cannot be
  // restored.
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\nengines/second/\n.engines/first/.env'},['--yes'],/not a complete gtmworks backup: it does not hold every Company Engine\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env\n.engines/second/.env'},['--yes'],/not a complete gtmworks backup: it does not hold every Company Engine\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nopt/data/\nengines/first/\n.engines/first/.env'},['--yes'],/not a gtmworks backup: it holds one Engine's data at opt\/data and every Engine's data under engines\/\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/second/\n.engines/second/.env'},['--yes'],/not a complete gtmworks backup: it does not hold the first Engine\./],
  // An Engine folder's name, and its whole file, are the installer's own (#378, X2): only a name like an Engine and a
  // 64-hex ENGINE_KEY are trusted, before anything stops.
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env',ARCHIVE_ENGINE_KEY:'not-a-key'},['--yes'],/the Engine first has no usable key\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env\nengines/Second_Engine/\n.engines/Second_Engine/.env'},['--yes'],/it names an Engine folder that is not usable \(Second_Engine\)\./],
 ];
 for(const [extra,flags,message] of cases) {
  m.clear();
  const refused=m.gtmworks(['restore',archive,'--version','v1.2.3',...flags],{extra});
  assert.match(refused.stderr,message,JSON.stringify(extra));
  nothingChanged(refused,JSON.stringify(extra));
 }
 // A release from before #349 would refuse the Agents' data only after the volumes are removed: it is asked first.
 const targetInstaller=join(m.env.FIXTURE,'v1.2.3','install.sh');
 const withAgents=readFileSync(targetInstaller,'utf8');
 writeFileSync(targetInstaller,withAgents.replace(/^# restore accepts opt\/data.*\n/m,''));
 m.clear();
 const older=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nopt/data/'}});
 assert.match(older.stderr,/gtmworks v1\.2\.3 cannot restore .*old\.tgz: it holds the Agents' data, which releases before it cannot restore\./);
 nothingChanged(older,'a release before the Agents\' data');
 // A release from before #385 knows no .engines/ either, and is asked before the volumes go.
 writeFileSync(targetInstaller,withAgents.replace(/\.engines\/\*/g,'opt/data'));
 m.clear();
 const noKeys=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\n.engines/first/.env'}});
 assert.match(noKeys.stderr,/gtmworks v1\.2\.3 cannot restore .*old\.tgz: it holds the Engines' keys, which releases before it cannot restore\./);
 nothingChanged(noKeys,'a release before the Engines\' keys');
 writeFileSync(targetInstaller,withAgents);
 // A release from before #386 knows no engines/ either: each Company's Engine data is asked about before the volumes go.
 writeFileSync(targetInstaller,withAgents.replace(/^# restore accepts engines.*\n/m,''));
 m.clear();
 const noEngines=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env'}});
 assert.match(noEngines.stderr,/gtmworks v1\.2\.3 cannot restore .*old\.tgz: it holds each Company's Engine data, which releases before it cannot restore\./);
 nothingChanged(noEngines,'a release before the Engines\' data');
 // An archive whose migrations cannot be read is not taken for one with none.
 m.clear();
 const unread=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_UNREADABLE:'1'}});
 assert.match(unread.stderr,/Could not read the migrations in .*old\.tgz\./);
 nothingChanged(unread,'unreadable');
});

test('gtmworks backup takes an optional destination and keeps backups/ in the install folder as the default', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 ok(m.gtmworks(['backup']));
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${join(m.dir,'backups')}`]);
 const elsewhere=join(m.root,'elsewhere');
 m.clear();
 ok(m.gtmworks(['backup',elsewhere]));
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${elsewhere}`]);
 // One destination, and nothing more.
 m.clear();
 const extra=m.gtmworks(['backup',elsewhere,'another']);
 assert.equal(extra.status,2);
 assert.match(extra.stderr,/Unexpected argument: another/);
 assert.deepEqual(m.installer(),[]);
});

test('gtmworks restore finds backups/<name> in the install folder when the current folder has none', t => {
 const m=machine(t);
 ok(m.line());
 mkdirSync(join(m.dir,'backups'));
 writeFileSync(join(m.dir,'backups/gtmworks-1.tgz'),'archive');
 m.clear();
 ok(m.gtmworks(['restore','backups/gtmworks-1.tgz']));
 assert.deepEqual(m.installer(),[`${hex('c')} restore ${join(m.dir,'backups/gtmworks-1.tgz')}`]);
 // One in the current folder is the one meant.
 mkdirSync(join(m.work,'backups'));
 writeFileSync(join(m.work,'backups/gtmworks-1.tgz'),'mine');
 m.clear();
 ok(m.gtmworks(['restore','backups/gtmworks-1.tgz']));
 assert.deepEqual(m.installer(),[`${hex('c')} restore ${join(m.work,'backups/gtmworks-1.tgz')}`]);
});

test('gtmworks status reports every service and fails when one is not healthy', t => {
 const m=machine(t);
 ok(m.line());
 const healthy=m.gtmworks(['status']);
 ok(healthy);
 assert.match(healthy.stdout,/^db +healthy$/m);
 assert.match(healthy.stdout,/^web +healthy$/m);
 assert.match(healthy.stdout,/^worker +healthy \(running; it has no health check of its own\)$/m);
 assert.match(healthy.stdout,/http:\/\/gateway:8080\/api\/health 200/);
 assert.equal(healthy.stdout.trim().split('\n').at(-1),'All 3 services are healthy.');
 // backups/ may be a symlink to a disk of its own: the count and total size read the directory it names.
 const disk=join(m.root,'backup-disk');
 mkdirSync(disk);
 const today=new Date().toISOString().slice(0,10).replaceAll('-','');
 writeFileSync(join(disk,`gtmworks-${today}T000000Z-1.tgz`),Buffer.alloc(1024*1024));
 symlinkSync(disk,join(m.dir,'backups'));
 const withBackups=m.gtmworks(['status']);
 ok(withBackups);
 assert.match(withBackups.stdout,/^Backups: 1 archives, [0-9.]+[KMG] in .*\/backups\.$/m);
 assert.doesNotMatch(withBackups.stdout,/^Backups: 1 archives, 0 /m);
 const sick=m.gtmworks(['status'],{extra:{UNHEALTHY:'web'}});
 assert.equal(sick.status,1);
 assert.match(sick.stdout,/^web +NOT HEALTHY: exited$/m);
 assert.match(sick.stderr,/Not healthy: web\./);
});

test('CI runs the one line twice, gtmworks status from a new shell, an update, a refusal, a failed update and going back', () => {
 const steps=installJob().steps;
 const step=steps.find(step=>step.env?.INSTALL_REF);
 assert.ok(step,'the job runs the install proof');
 // The one line runs in the proof's last area, after the release install's own update: the whole proof is one step (#402).
 const run=step.run;
 assert.ok(run.indexOf("fail 'the previous release install'")<run.indexOf('# one-line: the one line (#51)'),'after the release install');
 assert.equal(step.env.DOCKER_HOST,'tcp://127.0.0.1:2375');
 assert.ok(steps.indexOf(step)<steps.length-1,'before the step that removes the Docker machine');
 assert.equal(steps.at(-1).run,'bash scripts/ci-install-machine.sh stop','the last step removes the machine (#608)');
 for(const pattern of [
  /line\(\) \{ curl -fsSL "\$GTMWORKS_GET" \| sh -s -- "\$@"; \}/,
  /GTMWORKS_RELEASES="file:\/\/\$releases"/,
  // #3654: the release's own image, by the digest its install.sh pins, never a helper's pull that happened to show a digest.
  /\[\[ \$first == \*@sha256:\* \]\] \|\| fail/,
  /grep -Fx "gtmworks v0\.0\.0: \$first" one-line\.log \|\| fail 'the log shows the image pulled by digest'/,
  /if grep -Ei 'compose build\|\\\[\\\+\\\] Building' one-line\.log; then fail/,
  /http:\/\/gateway:8080\/api\/health 200/,
  /for run in again held version; do/,
  // #904: one run again while a stand-in updater tick holds the install lock: the installer waits for it, then repairs.
  /flock "\$dir\/\.install\.lock" sh -c ': > "\$1"; exec sleep 30' sh "\$RUNNER_TEMP\/tick-held" & tick=\$!/,
  /grep -F 'Waiting up to 60 seconds for the updater' "one-line-\$run\.log" \|\| fail/,
  /args=\(--version v0\.0\.0\)/,
  /\[\[ \$\(sha256sum < \.env\.install\) == "\$checksum" \]\]/,
  /one-line-probe/,
  /env -i HOME="\$HOME" [^\n]*\\\n\s+sh -lc 'command -v gtmworks && gtmworks status'/,
  /All \[0-9\]\+ services are healthy/,
  /gtmworks update \|\| fail 'gtmworks update'/,
  /git -C "\$workspace" show "\$older_command:scripts\/get\.sh" \| sed '\/\^ \*elif \\\[ "\$operation" = sign-in \\\]\/d' > gtmworks\.sh\.older/,
  /grep -Fx 'Unexpected argument: claude' "\$RUNNER_TEMP\/older-command\.log"/,
  /grep -Fx 'gtmworks sign-in claude needs --company <id-or-name>\.' "\$RUNNER_TEMP\/updated-command\.log"/,
  /\^Backup: /,
  /To go back to v0\.0\.0: gtmworks restore '\$archive' --version v0\.0\.0/,
  /gtmworks v0\.0\.1 is running: \$next/,
  /if gtmworks update --version v0\.0\.0 > /,
  /owners=\$\(owned_by_others "\$dir"\)/,
  /find "\$1" -xdev ! -user "\$\(id -u\)" ! -path '\*\/\.work-disks\/\*\/fs'/,
  /gtmworks update --version v0\.0\.2 --no-backup/,
  /Applying migration: 99999999999999_failure\.sql/,
  /\[\[ \$\(compose ps -q web\) == "\$old_web" \]\]/,
  /to_regclass\('public\.update_should_rollback'\) is null/,
  /eval "\$back"/,
  /services=\$\(compose config --services\) \|\| fail [^\n]*\n\s*\[\[ -n \$services \]\] \|\| fail [^\n]*\n\s*for service in \$services; do/,
  /if eval "\$back" < \/dev\/null > [^\n]*; then [^\n]*fail 'going back without --yes must ask first'/,
  /eval "\$back --yes" \|\| fail/,
  /if line --dir "\$fresh" > [^\n]*; then [^\n]*fail 'a second install folder must be refused'/,
  /\[\[ ! -e \$fresh \]\]/,
  /line --version v0\.0\.0 --dir "\$fresh" \|\| fail/,
  /grep -Fx "Installing gtmworks v0\.0\.0 into \$fresh\."/,
  /\[\[ \$\(web_image\) == \$\(docker image inspect -f '\{\{\.Id\}\}' "\$first"\) \]\]/,
 ]) assert.match(run,pattern);
 // The per-service loop reads a list it checked is not empty.
 assert.doesNotMatch(run,/for service in \$\(compose config --services\)/);
 // The --version run names a release that is not the latest, in a folder of its own, after the first install is gone.
 const versionRun=run.indexOf('line --version v0.0.0 --dir "$fresh"');
 assert.ok(versionRun>run.lastIndexOf('compose down -v'));
 assert.ok(run.lastIndexOf(`'[{"tag_name":"v0.0.0"},{"tag_name":"v0.0.1"}]'`,versionRun)>run.indexOf('eval "$back --yes"'));
 // #437: the older command is swapped in before the update, and sign-in is run after it.
 assert.ok(run.indexOf('older-command.log')<run.indexOf("gtmworks update || fail")&&run.indexOf("gtmworks update || fail")<run.indexOf('updated-command.log'));
 // The failing update runs after the successful one, and the refusal reads back the running image and migrations.
 assert.ok(run.indexOf('--version v0.0.2')>run.indexOf("gtmworks update || fail"));
 assert.match(run,/\[\[ \$\(web_image\) == "\$image" && \$\(cat \.install-release\) == "\$next"/);
 assert.match(run,/migrations \| diff -u "\$RUNNER_TEMP\/updated-migrations" -/);
});

// #378 (T4): the archive-layout check is the target installer's own `check-restore`, so get.sh and install.sh cannot drift.
test('gtmworks restore --version asks the target release\'s own installer to check the archive', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const release=join(m.env.FIXTURE,'v1.2.3');
 writeFileSync(join(release,'install.sh'),`#!/bin/sh
release_image=${ref('v1.2.3')}
# check-restore
if [ "$1" = check-restore ]; then echo 'The backup does not hold an Engine for every Company.' >&2; exit 1; fi
exit 0
`);
 writeFileSync(join(release,'docker-compose.install.yml'),composeTemplate.replaceAll('@REF@',ref('v1.2.3')).replaceAll('@ADDON@',addonRef('v1.2.3')));
 m.clear();
 const refused=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']);
 assert.notEqual(refused.status,0);
 assert.match(refused.stderr,/The backup does not hold an Engine for every Company\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[],'nothing was restored or backed up');
 assert.doesNotMatch(m.docker(),/ down$|^volume rm /,'nothing stopped or removed');
});

// #4411: a gzip archive has no index, so a list is one full read of it. A release that checks the archive itself reads it
// for that check; get.sh lists it only for a release without the check.
test('gtmworks restore --version lists the archive itself only for a release that cannot check it', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const lists=()=>m.docker().split('\n').filter(line=>/ tar -tzf -$/.test(line)).length;
 const targetInstaller=join(m.env.FIXTURE,'v1.2.3','install.sh');
 const before=readFileSync(targetInstaller,'utf8');
 // The stand-in without check-restore: get.sh lists the archive once, and refuses one it cannot list.
 m.clear();
 const unlisted=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_UNLISTED:'1'}});
 assert.equal(unlisted.status,1);
 assert.match(unlisted.stderr,/old\.tgz cannot be read as a gtmworks backup archive\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[],'nothing was restored or backed up');
 m.clear();
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(lists(),1,'a release without the check: listed once');
 // The same release with check-restore goes back whole, and the archive is not listed beside its check.
 ok(m.gtmworks(['update']));
 writeFileSync(targetInstaller,before.replace('case "$op" in\n','case "$op" in\n check-restore) echo \'The backup can be restored.\'; exit 0;;\n'));
 m.clear();
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(lists(),0,'a release with the check: not listed again');
 assert.deepEqual(m.installer().map(line=>line.replace(/^\w+ /,'').split(' ')[0]),['check-restore','backup','','restore','update'],'checked by the target release first, then the whole go-back');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
});

test('the install guide installs with the one line, keeps the source route under From source, and updates with gtmworks update', () => {
 const readme=readFileSync('README.md','utf8');
 const guide=readFileSync('docs/install.md','utf8');
 const line=`curl -fsSL https://raw.githubusercontent.com/${repo}/main/scripts/get.sh | sh`;
 assert.ok(readme.includes(line),'README installs with the one line');
 assert.ok(readme.includes('](docs/install.md)'),'README links the install guide');
 const install=guide.split(/^## Install$/m)[1].split(/^## /m)[0];
 const firstBlock=install.match(/```sh\n([^`]*)```/)[1].trim();
 assert.equal(firstBlock,line);
 assert.ok(install.trim().startsWith('On a Linux server with Docker, run:'));
 const source=install.split(/^### From source$/m)[1];
 assert.ok(source,'Install has a From source subsection');
 assert.match(source,/sh scripts\/install\.sh/);
 assert.doesNotMatch(install.split(/^### From source$/m)[0],/sh scripts\/install\.sh/);
 const update=guide.split(/^## Update$/m)[1].split(/^## /m)[0];
 assert.match(update,/```sh\ngtmworks update /);
 assert.doesNotMatch(update,/scripts\/install\.sh/);
 // The line on the install guide is the one get.sh prints.
 assert.ok(spawnSync('sh',[getScript,'--help'],{encoding:'utf8'}).stderr.includes(line));
 assert.match(getText,/GTMWORKS_RELEASES/);
 // #378 S4: memory lives in the Company's Engine, so no agent can repeat another Company's facts; the memory figure
 // names the install job's idle-Engine measurement as where it comes from.
 assert.doesNotMatch(guide,/repeat facts from one company/);
 assert.match(guide,/install job prints the memory one idle Engine uses/);
});

// #443: Update now and automatic updates, through the updater on the host (ADR 0058). The web app only records a request
// in public.install_updates; the updater reads it and runs `gtmworks update` itself, to the newest of the channel.
test('the line puts the updater in cron where systemd user units are missing, once, with this run\'s PATH', t => {
 const m=machine(t);
 const installed=m.line(['--version','v1.2.3'],{extra:{DOCKER_HOST:'unix:///run/user/1000/docker.sock'}});
 ok(installed);
 assert.match(installed.stdout,/^The gtmworks updater runs every minute \(cron\)/m);
 const command=join(m.home,'.local/bin/gtmworks');
 const lines=m.crontab().split('\n').filter(Boolean);
 assert.equal(lines.length,1);
 assert.equal(lines[0],`* * * * * env 'PATH=${m.env.PATH}' 'DOCKER_HOST=unix:///run/user/1000/docker.sock' '${command}' updater > /dev/null 2>&1 # gtmworks updater`);
 // Run again, other lines of the table stay and the updater's is not doubled.
 writeFileSync(m.env.CRONTAB_FILE,`0 3 * * * backup-me\n${lines[0]}\n`);
 ok(m.gtmworks(['install']));
 assert.deepEqual(m.crontab().split('\n').filter(Boolean).map(line=>line.endsWith('# gtmworks updater')?'updater':line),['0 3 * * * backup-me','updater']);
 assert.match(m.gtmworks(['status']).stdout,/^Updater: cron, every minute$/m);
 // The line runs: its command, as cron's shell runs it (with `%` unescaped), reaches the updater, which reads the row.
 m.clearUpdates();
 const cronCommand=m.crontab().split('\n').find(line=>line.endsWith('# gtmworks updater')).replace(/^(\S+ ){5}/,'').replace(/\\%/g,'%');
 ok(spawnSync('/bin/sh',['-c',cronCommand],{env:{...m.env,PATH:'/usr/bin:/bin'},encoding:'utf8'}),'the cron line runs');
 assert.deepEqual(m.updates(),['read ']);
});

test('a PATH with spaces and % reaches cron and systemd whole, each value quoted and % escaped', t => {
 const m=machine(t);
 const path=`${m.env.PATH}:/mnt/c/Program Files/Docker 100%`;
 ok(m.line(['--version','v1.2.3'],{extra:{PATH:path}}));
 assert.equal(m.crontab().trim(),`* * * * * env 'PATH=${path.replace('%','\\%')}' '${join(m.home,'.local/bin/gtmworks')}' updater > /dev/null 2>&1 # gtmworks updater`);
 ok(m.gtmworks(['install'],{extra:{PATH:path,SYSTEMD_USER:'1'}}));
 assert.match(readFileSync(join(m.home,'.config/systemd/user/gtmworks-updater.service'),'utf8'),new RegExp(`^Environment="PATH=${path.replace('%','%%').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}"$`,'m'));
});

test('where systemd user units exist the updater is a user timer, and the line says how to keep it running signed out', t => {
 const m=machine(t);
 const installed=m.line(['--version','v1.2.3'],{extra:{SYSTEMD_USER:'1'}});
 ok(installed);
 const units=join(m.home,'.config/systemd/user');
 const service=readFileSync(join(units,'gtmworks-updater.service'),'utf8');
 assert.match(service,new RegExp(`^ExecStart="${join(m.home,'.local/bin/gtmworks')}" updater$`,'m'));
 assert.match(service,/^Type=oneshot$/m);
 assert.match(readFileSync(join(units,'gtmworks-updater.timer'),'utf8'),/^OnUnitActiveSec=1min$/m);
 assert.match(m.scheduler(),/^--user enable --now gtmworks-updater\.timer$/m);
 assert.match(installed.stdout,/sudo loginctl enable-linger /);
 assert.equal(m.crontab(),'','no cron line next to the timer');
 assert.match(m.gtmworks(['status'],{extra:{SYSTEMD_USER:'1'}}).stdout,/^Updater: a systemd user timer, every minute$/m);
});

// #4499: one updater per machine. Two ran on one install: the cron line took the lock from the timer and held none of the
// settings its owner had put on the timer.
test('an install run where systemd does not answer keeps the timer that is enabled, and leaves no cron line', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3'],{extra:{SYSTEMD_USER:'1'}}));
 // As cron runs it: no way to the user's systemd.
 const again=m.gtmworks(['install']);
 ok(again);
 assert.equal(m.crontab(),'','no cron line beside the timer');
 assert.match(again.stdout,/^The gtmworks updater stays the systemd user timer that is enabled here/m);
 assert.match(m.gtmworks(['status']).stdout,/^Updater: a systemd user timer, every minute$/m);
 // A machine that already holds both, whose cron line runs the install: the line goes, and the other lines stay.
 writeFileSync(m.env.CRONTAB_FILE,"0 3 * * * backup-me\n* * * * * 'gtmworks' updater > /dev/null 2>&1 # gtmworks updater\n");
 assert.match(m.gtmworks(['status']).stdout,/^Updater: a systemd user timer and a cron line, both every minute \(run gtmworks install to keep the timer alone\)$/m);
 ok(m.gtmworks(['install']));
 assert.equal(m.crontab(),'0 3 * * * backup-me\n');
});

test('an install with the timer takes the updater\'s line out of cron and leaves every other line as it was', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const updater=m.crontab();
 assert.match(updater,/# gtmworks updater\n$/);
 writeFileSync(m.env.CRONTAB_FILE,`0 3 * * * backup-me\n${updater}`);
 ok(m.gtmworks(['install'],{extra:{SYSTEMD_USER:'1'}}));
 assert.equal(m.crontab(),'0 3 * * * backup-me\n');
 // A table with nothing of the updater's is not written again.
 const held=statSync(m.env.CRONTAB_FILE).mtimeMs;
 ok(m.gtmworks(['install'],{extra:{SYSTEMD_USER:'1'}}));
 assert.equal(statSync(m.env.CRONTAB_FILE).mtimeMs,held);
});

test('a machine with neither systemd user units nor cron installs gtmworks and says the updater is missing', t => {
 const m=machine(t,{cron:false});
 const installed=m.line(['--version','v1.2.3']);
 ok(installed);
 assert.match(installed.stdout,/no systemd user timers and no cron, so the gtmworks updater is not installed/);
 assert.match(m.gtmworks(['status']).stdout,/^Updater: not installed \(run gtmworks install\)$/m);
});

test('gtmworks updater: an Owner\'s request runs gtmworks update to the newest of the channel and records it', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear(); m.clearUpdates();
 // Nothing asked, automatic updates off: the updater reads and does nothing.
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ']);
 assert.deepEqual(m.installer(),[]);
 m.setRow('button=t auto=f state=requested used=');
 m.clearUpdates();
 const run=m.gtmworks(['updater']);
 ok(run);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('c')} update`]);
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 assert.match(run.stdout,/^Updated to gtmworks v1\.10\.0\.$/m);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.match(m.file('.gtmworks-updater.log'),/gtmworks v1\.10\.0 is running/);
 // The log can hold the setup link while first run is open: it is the install user's alone.
 assert.equal(spawnSync('stat',['-c','%a',join(m.dir,'.gtmworks-updater.log')],{encoding:'utf8'}).stdout.trim(),'600');
 // Done once: the next run does nothing.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer(),[]);
 // Asked while already on the newest: nothing to update, and an Administrator is told so (#468).
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','updating ','current v1.10.0']);
 assert.deepEqual(m.installer(),[]);
});

// #3168: one update attempt has one identity. A result names the attempt the run that wrote it read, so an automatic
// update's result can never land on an Owner's request recorded while it ran; the request then runs as its own attempt,
// and its result lands on it.
test('an update\'s result names the attempt it ran for, so an automatic result never lands on a request recorded meanwhile (#3168)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=7200 attempt=4');
 m.idle();
 m.clear(); m.clearUpdates();
 // The Owner asks while the automatic update copies its backup: the row becomes the request's attempt 5.
 const run=m.gtmworks(['updater'],{extra:{AT_BACKUP:`printf 'button=t auto=t state=requested used=7200 attempt=5\\n' > "$UPDATES_FILE"`}});
 ok(run);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n','the automatic update ran');
 assert.equal(m.row(),'button=t auto=t state=requested used=7200 attempt=5','its result is not written on the request');
 assert.doesNotMatch(m.updates().join('\n'),/^updated /m,'and is not recorded as the request\'s result');
 // The request runs as its own attempt, and its own result lands on it.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','updating ','current v1.10.0']);
 assert.equal(m.row(),'button=t auto=t state=current used=7200 attempt=5');
});

// After the server starts again, no Company's Engine or sandbox can start until its work disk is mounted (#507, ADR
// 0032): every run of the updater asks the install's own installer to mount them, before it reads the database, so a
// machine whose database is not up yet gets its disks too.
test('every updater run asks the installer to mount the work disks first, with nothing asked of the database', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.disks(),[`${hex('a')} disks`]);
 assert.deepEqual(m.installer(),[]);
 assert.match(getText,/flock -n 7 \|\| return 0\n(  #.*\n)+  run_installer disks > "\$dir\/\.gtmworks-disks\.log" 2>&1 \|\| true\n(  #.*\n)+  addon_requests\n(  #.*\n)+  \( flock -n 9 \|\| exit 0; \( check_project_owner \) > \/dev\/null 2>&1 \|\| exit 0; drop_gone_addons \) 9>> "\$update_lock"\n(  #.*\n)+  if \[ -f "\$dir\/\.gtmworks-pulled-new" \]; then\n    \( flock -n 9 \|\| exit 0; \( check_project_owner \) > \/dev\/null 2>&1 \|\| exit 0\n      run_installer images > "\$dir\/\.gtmworks-images\.log" 2>&1 \|\| true \) 9>> "\$update_lock"\n  fi\n(  #.*\n)+  \( flock -n 9 \|\| exit 0; publish_generation_pending \) 9>> "\$update_lock"\n(  #.*\n)+  \( flock -n 9 \|\| exit 0; warm_recover_route \) 9>> "\$update_lock"\n  # No database/);
});

test('the updater carries out an Add-on an Administrator asked for, and writes how it ended (#1367)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 // Each run first drops a request no Company wants any more (each removed it while it waited).
 const dropped=/^update public\.install_addons i set state='idle'.*not exists\(select 1 from public\.company_addons c where c\.addon=i\.addon and c\.turned_on\);/;
 const after=extra=>{
  m.clear(); rmSync(m.env.ADDONS_LOG,{force:true}); ok(m.gtmworks(['updater'],{extra}));
  const [first,...rest]=m.addons();
  assert.match(first,dropped);
  return rest;
 };
 // A first install: working while the installer builds or pulls it, then done with the version that runs.
 // Each write names the image the install's files pin, which working records and the outcome is written for (#3474).
 const pin=addonRef('v1.2.3');
 assert.deepEqual(after({ADDON_ROWS:'plan-board|'}),[`update public.install_addons set state='working', pinned=nullif(:'pinned',''), changed_at=now() where addon=:'addon'; addon=plan-board version= pinned=${pin}`,
  `update public.install_addons set state='done', version=:'version', changed_at=now()         where addon=:'addon' and pinned is not distinct from nullif(:'pinned',''); addon=plan-board version=0.2.0 pinned=${pin}`]);
 assert.deepEqual(m.installer(),[`${hex('a')} addon plan-board`]);
 assert.match(m.file('.gtmworks-addon.log'),/Building/);
 // An update that finds the version already running is current; one the installer ran and could not finish (exit 1,
 // or any status but a lock it could not take, #1596) is failed.
 assert.match(after({ADDON_ROWS:'plan-board|0.2.0'}).at(-1),new RegExp(`state='current', version=:'version'.* version=0\\.2\\.0 pinned=${pin}$`));
 for(const status of ['1','4']) assert.match(after({ADDON_ROWS:'plan-board|0.1.0',ADDON_FAILS:status}).at(-1),/state='failed'/,status);
 // A main build's Add-on names its build after the version (#3410): read whole, spaces and all, and written as it ran.
 assert.match(after({ADDON_ROWS:'plan-board|0.2.0',ADDON_VERSION:'0.2.0 (main a1b2c3d)'}).at(-1),new RegExp(`state='done', version=:'version'.* version=0\\.2\\.0 \\(main a1b2c3d\\) pinned=${pin}$`));
 assert.match(after({ADDON_ROWS:'plan-board|0.2.0 (main a1b2c3d)',ADDON_VERSION:'0.2.0 (main a1b2c3d)'}).at(-1),new RegExp(`state='current', version=:'version'.* version=0\\.2\\.0 \\(main a1b2c3d\\) pinned=${pin}$`));
 assert.match(after({ADDON_ROWS:'plan-board|0.2.0',ADDON_VERSION:'0.2.0 (main a1b2c3d); rm'}).at(-1),/state='failed'/);
 // Nothing asked: nothing done; an Add-on outside the catalogue is never passed to the installer.
 assert.deepEqual(after({}),[]);
 assert.deepEqual(after({ADDON_ROWS:'evil;rm|'}),[]);
 assert.deepEqual(m.installer(),[]);
});

// #3429: an update whose pinned Add-on did not start leaves its row failed and the one before it running (or none). The
// next run of the updater asks the row again, as a request, while the image the files pin is not the one that runs, and
// the database lets it at most every ten minutes; an Add-on that runs the pinned image is left as it is.
test('the updater asks again a failed Add-on whose pinned image is not the one running (#3429)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const retry=/^update public\.install_addons set state='requested', changed_at=now\(\) where addon=:'addon' and state='failed'\s+and \(pinned is distinct from :'pinned' or changed_at < now\(\) - interval '10 minutes'\)\s+and exists\(select 1 from public\.company_addons c where c\.addon=:'addon' and c\.turned_on\); addon=plan-board version= pinned=\S+$/;
 const after=extra=>{
  m.clear(); rmSync(m.env.ADDONS_LOG,{force:true}); ok(m.gtmworks(['updater'],{extra}));
  return m.addons().slice(1);
 };
 // The pinned image runs, healthy or with no health check: nothing is asked again.
 assert.deepEqual(after({}),[]);
 assert.deepEqual(after({ADDON_HEALTH:''}),[]);
 // The one before it runs, none does, or the pinned one runs but is not healthy, as a start that failed may leave it:
 // the failed row is asked again, then carried out as a request is.
 for(const extra of [{ADDON_IMAGE:addonRef('v1.3.0')},{ADDON_STOPPED:'1'},{ADDON_HEALTH:'unhealthy'},{ADDON_HEALTH:'starting'}]) {
  const lines=after(extra);
  assert.equal(lines.length,1,JSON.stringify(extra));
  assert.match(lines[0],retry,JSON.stringify(extra));
 }
 // The row it made a request is carried out in the same run: the installer starts the pinned Add-on.
 const lines=after({ADDON_STOPPED:'1',ADDON_ROWS:'plan-board|0.1.0'});
 assert.match(lines[0],retry);
 assert.deepEqual(lines.slice(1).map(line=>line.match(/set state='(\w+)'/)[1]),['working','done']);
 assert.deepEqual(m.installer(),[`${hex('a')} addon plan-board`]);
});

// #3474: an Add-on's outcome is written for the image its run started. An updater run starts the pinned Add-on; before it
// writes done, a person's update started another release's Add-on, which failed: that failure stays, and the next run
// asks the row again at once, as its failure was not the files' image.
test('an older updater run\'s outcome never covers a newer release\'s Add-on failure (#3474)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const row=join(m.root,'addon-row');
 const pin=addonRef('v1.2.3'), other=addonRef('v1.3.0');
 const run=extra=>{ m.clear(); rmSync(m.env.ADDONS_LOG,{force:true}); ok(m.gtmworks(['updater'],{extra:{ADDON_ROW:row,...extra}})); return m.addons().slice(1); };
 // Without a race the run's own outcome lands, for its own pin.
 writeFileSync(row,'requested \n');
 run({ADDON_ROWS:'plan-board|0.1.0'});
 assert.equal(readFileSync(row,'utf8'),`done ${pin}\n`);
 // The race: the row names the other release's image and failed before this run's done is written, which then matches
 // nothing; the failure stays.
 writeFileSync(row,'requested \n');
 const raced=run({ADDON_ROWS:'plan-board|0.1.0',ADDON_RACE:other});
 assert.deepEqual(raced.map(line=>line.match(/set state='(\w+)'/)[1]),['working'],'done is not written over the failure');
 assert.equal(readFileSync(row,'utf8'),`failed ${other}\n`);
 // This run's own failure, or a lock it could not take, is written over nothing either.
 for(const status of ['1','75']) {
  writeFileSync(row,'requested \n');
  run({ADDON_ROWS:'plan-board|0.1.0',ADDON_RACE:other,ADDON_FAILS:status});
  assert.equal(readFileSync(row,'utf8'),`failed ${other}\n`,status);
 }
 // Files a person's update put in place before the installer took its lock: the installer names the image it started,
 // and the outcome is written for that one.
 writeFileSync(row,'requested \n');
 run({ADDON_ROWS:'plan-board|0.1.0',ADDON_STARTED:other});
 assert.equal(readFileSync(row,'utf8'),`done ${other}\n`);
 // The next run, the other image still not running healthy: the failed row was another image's, so it is asked again
 // without waiting ten minutes.
 writeFileSync(row,`failed ${other}\n`);
 const next=run({ADDON_IMAGE:pin.replace(/sha256:.*/,'sha256:'+'0'.repeat(64))});
 assert.equal(next.length,1);
 assert.equal(readFileSync(row,'utf8'),`requested ${other}\n`);
 // A failure of the files' own image waits its ten minutes.
 writeFileSync(row,`failed ${pin}\n`);
 assert.deepEqual(run({ADDON_STOPPED:'1'}),[]);
 assert.equal(readFileSync(row,'utf8'),`failed ${pin}\n`);
});

// A process that holds a lock file, as a running install (.install.lock) or a person's update (update.lock) does.
// With `until`, it lets go once that file exists, first copying `migrate` ([from,to]) as a step that migrated would.
const holdLock=async(t,file,{until='',migrate=['','']}={})=>{
 const script='exec 9>"$1"; flock -n 9 || exit 1; echo held; [ -n "$2" ] || exec sleep 60; while [ ! -f "$2" ]; do sleep 0.1; done; [ -z "$3" ] || cp "$3" "$4"';
 const holder=spawn('sh',['-c',script,'sh',file,until,...migrate]);
 t.after(()=>holder.kill('SIGKILL'));
 await new Promise(resolve=>holder.stdout.once('data',resolve));
 return {release:async()=>{ const gone=new Promise(resolve=>holder.once('exit',resolve)); holder.kill('SIGKILL'); await gone; }};
};

// #1596: a request is failed only when the installer ran under its lock and failed; a lock it could not take leaves the
// request waiting, and a person's update that holds the update lock leaves every request as it is.
test('an Add-on request that meets a held install lock waits for the next run instead of failing (#1596)', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const tick=()=>{
  m.clear(); rmSync(m.env.ADDONS_LOG,{force:true});
  const run=m.gtmworks(['updater'],{extra:{ADDON_ROWS:'plan-board|',INSTALL_LOCK_WAIT:'1'}});
  ok(run);
  return run;
 };
 const states=()=>m.addons().slice(1).map(line=>line.match(/set state='(\w+)'/)[1]);
 // Another install holds the install lock past the installer's wait: nothing was deployed, so the request is asked again.
 const install=await holdLock(t,join(m.dir,'.install.lock'));
 const waited=tick();
 assert.deepEqual(states(),['working','requested']);
 assert.deepEqual(m.installer(),[],'the installer stopped at its lock');
 assert.match(waited.stdout,/^Another install step holds the install lock: the plan-board Add-on waits for the next run of the updater\.$/m);
 assert.doesNotMatch(waited.stderr,/could not be installed/);
 // The next tick, with the lock free, installs it.
 await install.release();
 tick();
 assert.deepEqual(states(),['working','done']);
 assert.deepEqual(m.installer(),[`${hex('a')} addon plan-board`]);
 // A person's own update holds the update lock: no request is taken up, and no row changes.
 const update=await holdLock(t,join(m.home,'.local/state/gtmworks/update.lock'));
 tick();
 assert.deepEqual(m.addons(),[]);
 assert.deepEqual(m.installer(),[]);
 await update.release();
});

test('gtmworks\'s own update that meets a held install lock changes nothing and stays asked or due (#1596)', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const install=await holdLock(t,join(m.dir,'.install.lock'));
 const extra={INSTALL_LOCK_WAIT:'1'};
 const unchanged=label=>{
  assert.equal(m.file('.gtmworks-version'),'v1.2.3\n',label);
  assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`,label);
  assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.2.3/install.sh'),'utf8'),`${label}: the release's own installer is back`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false,`${label}: nothing is left to finish`);
  assert.deepEqual(m.installer(),[],`${label}: the installer stopped at its lock`);
 };
 // An Administrator's request: the backup before the update meets the lock, so the request goes back to requested.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const asked=m.gtmworks(['updater'],{extra});
 ok(asked);
 assert.deepEqual(m.updates(),['read ','updating ','requested ']);
 assert.equal(m.row(),'button=t auto=f state=requested used=');
 assert.match(m.file('.gtmworks-updater.log'),/^Another install step held the install lock, so nothing was updated: gtmworks v1\.2\.3 keeps serving\./m);
 assert.doesNotMatch(m.file('.gtmworks-updater.log'),/The backup failed/);
 assert.match(asked.stdout,/^Another install step holds the install lock: the update waits for the next run of the updater\.$/m);
 unchanged('requested');
 // An automatic update stays due.
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read '],'asked once more before the backup, which met the lock');
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')),'the automatic update stays due');
 assert.equal(m.row(),'button=t auto=t state=idle used=');
 unchanged('automatic');
 // The next run with the lock free updates.
 await install.release();
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
});

// The update itself meets the lock (gtmworks update --no-backup, no backup before it). What the step that held the lock
// did is judged under that lock, once it lets go: nothing can move the schema between the check and the files going back.
test('an update whose installer meets the install lock waits for it, then judges the schema under it (#1596)', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const mark=join(m.root,'lock-refused');
 const update=extra=>{ m.clear(); return m.gtmworks(['update','--no-backup'],{extra:{INSTALL_LOCK_WAIT:'1',GTMWORKS_INSTALL_LOCK_WAIT:'10',LOCK_REFUSED_MARK:mark,...extra}}); };
 const files=tag=>{
  assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,`${tag}/install.sh`),'utf8'),`${tag}'s installer is in place`);
  assert.equal(m.file('docker-compose.install.yml'),readFileSync(join(m.env.FIXTURE,`${tag}/docker-compose.install.yml`),'utf8'));
 };
 // The holder lets go after the installer met it, with the schema as it was: the previous release's files go back, its
 // installer runs under the lock again, and the update exits 75 so it is asked again.
 await holdLock(t,join(m.dir,'.install.lock'),{until:mark});
 const back=update();
 assert.equal(back.status,75,back.stdout+back.stderr);
 assert.match(back.stderr,/^Another install step held the install lock, so the update to v1\.10\.0 did not run\.$/m);
 assert.match(back.stderr,/^gtmworks v1\.2\.3 keeps serving, on its own files again\.$/m);
 files('v1.2.3');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false);
 assert.deepEqual(m.installer(),[`${hex('a')} update`],'only the previous release\'s installer ran, under the lock');
 // The holder migrates after the installer met it, then lets go: the files never go back over that schema.
 rmSync(mark);
 await holdLock(t,join(m.dir,'.install.lock'),{until:mark,migrate:[join(m.env.FIXTURE,'migrations',hex('c')),m.env.DB_FILE]});
 const moved=update();
 assert.equal(moved.status,1,moved.stdout+moved.stderr);
 assert.match(moved.stderr,/^Its migrations may have been applied before it failed, so this install stays on v1\.10\.0: run gtmworks install to finish it\.$/m);
 files('v1.10.0');
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.deepEqual(m.installer(),[]);
});

test('an update whose installer meets an install lock held past its own wait leaves its files for gtmworks install (#1596)', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 await holdLock(t,join(m.dir,'.install.lock'));
 m.clear();
 const held=m.gtmworks(['update','--no-backup'],{extra:{INSTALL_LOCK_WAIT:'1',GTMWORKS_INSTALL_LOCK_WAIT:'1'}});
 assert.equal(held.status,1,held.stdout+held.stderr);
 assert.match(held.stderr,/^Another install step still holds the install lock, so this update cannot tell what it changed: v1\.10\.0's files stay in place\. Run gtmworks install once it finishes\.$/m);
 // An update the machine stopped in the middle of looks the same, and gtmworks install finishes it.
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.10.0/install.sh'),'utf8'));
 assert.match(m.file('.gtmworks-pending'),/^v1\.10\.0$/m);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 assert.deepEqual(m.installer(),[]);
});

test('a request that names a version or anything else changes nothing beyond the normal update', t => {
 // The updater reads six values and passes none of them to the update: it runs `gtmworks update` with no option, or
 // `gtmworks install` when the install's own files show an update did not finish (#3411), never a word of the row.
 assert.match(getText,/^  updater_step=update\n  if unfinished; then repair=yes updater_step=install; fi$/m);
 assert.match(getText,/read\) sql="select button, auto, state, coalesce\(floor\(extract\(epoch from now\(\) - \(to_jsonb\(u\)->>'used_at'\)::timestamptz\)\)::bigint::text, ''\), coalesce\(to_jsonb\(u\)->>'attempt',''\), coalesce\(to_jsonb\(u\)->>'generation',''\) from public\.install_updates u;";;/);
 assert.match(getText,/sh "\$dir\/gtmworks\.sh" --command --dir "\$dir" "\$updater_step" >> "\$log" 2>&1/);
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 for(const row of ['t|f|requested|t|v1.2.3|--channel main','t|f|requested|--version v1.3.0','t|f|requested; --version v1.3.0|t','t|f|requested`touch hacked`|t']) {
  m.clear(); m.clearUpdates();
  writeFileSync(join(m.dir,'.gtmworks-version'),'v1.2.3\n');
  const run=m.gtmworks(['updater'],{extra:{READ_ROW:row}});
  ok(run,row);
  const updates=m.installer().filter(line=>line.endsWith(' update'));
  if(/^t\|f\|requested\|/.test(row)) assert.deepEqual(updates,[`${hex('c')} update`],row);
  else assert.deepEqual(updates,[],row);
  assert.doesNotMatch(m.docker(),/main@|:main/,row);
  assert.equal(existsSync(join(m.work,'hacked'))||existsSync(join(m.dir,'hacked')),false,row);
  // Back to v1.2.3 for the next row.
  writeFileSync(join(m.dir,'install.sh'),readFileSync(join(m.env.FIXTURE,'v1.2.3/install.sh'),'utf8'));
  writeFileSync(join(m.dir,'.install-release'),`${ref('v1.2.3')}\n`);
 }
});

test('with the button off a request is ignored; with automatic updates on, a quiet install takes each newer version on the run after it', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=f auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const ignored=m.gtmworks(['updater']);
 ok(ignored);
 assert.match(ignored.stdout,/Update now button is off .*: ignored\./);
 assert.deepEqual(m.updates(),['read ','ignore ']);
 assert.deepEqual(m.installer(),[]);
 // Nobody has used it for over an hour and no Agent works: the stable tag names a build this install does not run, so
 // the update runs at once.
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup','update']);
 // The tag is read from the registry, never from GitHub's API, which answers 60 times an hour, and only its digest: the
 // check downloads no image (#3064).
 assert.match(m.docker(),new RegExp(`^buildx imagetools inspect ghcr\\.io/${repo}:stable$`,'m'));
 assert.doesNotMatch(m.docker(),new RegExp(`^pull -q ghcr\\.io/${repo}:stable$`,'m'));
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-due')),false);
 // Still quiet, the next run asks again, a minute later rather than an hour: the tag names nothing newer than the update
 // found, so nothing is installed, and that tag is not asked about again.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ']);
 assert.equal(m.file('.gtmworks-auto-checked'),`sha256:${mainHex}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ']);
 assert.equal(m.curl(),'','nothing newer behind the same tag: GitHub is not asked');
 // The tag moves while it is still quiet: the next run asks the update again, with no hour between.
 writeFileSync(join(m.dir,'.gtmworks-auto-checked'),`sha256:${'0'.repeat(64)}\n`);
 m.setRow('button=t auto=t state=updated used=7300');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ']);
 assert.equal(m.row(),'button=t auto=t state=updated used=7300','an update that found nothing newer leaves the state an Administrator reads');
 // A tag that cannot be read is no news: nothing runs and nothing waits.
 m.clear(); m.clearUpdates(); rmSync(join(m.dir,'.gtmworks-auto-checked'));
 ok(m.gtmworks(['updater'],{extra:{PROBE_FAILS:'1',PULL_FAILS:'1'}}));
 assert.deepEqual(m.updates(),['read ']);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-due')),false);
 // An update already due keeps the time it fell due: a registry that does not answer for a minute does not put off the
 // 24-hour fallback.
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),'1000\n');
 ok(m.gtmworks(['updater'],{extra:{PROBE_FAILS:'1',PULL_FAILS:'1'}}));
 assert.equal(m.file('.gtmworks-auto-due'),'1000\n');
});

// #3064: an automatic update that waits for an Agent asked the registry every minute by pulling the tag, so each move of
// the tag while it waited left one more whole image on the machine, with neither a tag nor a digest once the tag moved.
test('an automatic update that waits for an Agent downloads nothing while the tag moves, and a pull it falls back to records only the image it brought (#3064)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const busy={BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'};
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 // The tag moves three times while the Agent works: each run reads only its digest, and the update waits.
 for(const moved of ['3','4','5']) {
  m.clear(); m.clearUpdates();
  ok(m.gtmworks(['updater'],{extra:{...busy,PROBE_HEX:moved.repeat(64)}}),moved);
  assert.deepEqual(m.updates(),['read ','read '],moved);
  assert.deepEqual(m.installer(),[],moved);
  assert.match(m.docker(),new RegExp(`^buildx imagetools inspect ghcr\\.io/${repo}:stable$`,'m'),moved);
  assert.doesNotMatch(m.docker(),/^pull /m,`${moved}: reading the tag downloads nothing`);
 }
 assert.equal(existsSync(join(m.dir,'.gtmworks-pulled')),false,'nothing was downloaded, so nothing is recorded');
 // A machine whose registry cannot be asked for the digest alone pulls the tag, as before. Each pull, one pending download
 // after another with no switch, writes the exact ID it brought, read before the tag can move; the next run of the
 // updater has the installer remove the downloads a newer one replaced, under its lock.
 const id=c=>`sha256:${c.repeat(64)}`;
 for(const [moved,held,cleaned] of [['6','',false],['7',id('6'),true],['8',`${id('6')} ${id('7')}`,true]]) {
  m.clear(); m.clearUpdates();
  ok(m.gtmworks(['updater'],{extra:{...busy,PROBE_FAILS:'1',PULLED_ID:id(moved),HELD:held}}),moved);
  assert.match(m.docker(),new RegExp(`^pull -q ghcr\\.io/${repo}:stable$`,'m'),moved);
  assert.deepEqual(m.updates(),['read ','read '],moved);
  assert.deepEqual(m.installer(),cleaned?[`${hex('a')} images`]:[],moved);
  assert.equal(m.file('.gtmworks-pulled-new'),'',`${moved}: the updater is told to clean up`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pulled-new')),true,moved);
 }
 assert.equal(m.file('.gtmworks-pulled'),`${id('6')}\n${id('7')}\n${id('8')}\n`);
 // An image Docker held before the pull may be the owner's own: it is never taken for this install's download. Nor is
 // one pulled when Docker could not list what it held first.
 for(const extra of [{PULLED_ID:id('9'),HELD:`${id('9')} ${id('8')}`},{PULLED_ID:id('b'),LIST_FAILS:'1'}]) {
  rmSync(join(m.dir,'.gtmworks-pulled-new'),{force:true});
  m.clear();
  ok(m.gtmworks(['updater'],{extra:{...busy,PROBE_FAILS:'1',...extra}}));
  assert.match(m.docker(),new RegExp(`^pull -q ghcr\\.io/${repo}:stable$`,'m'));
  assert.equal(m.file('.gtmworks-pulled'),`${id('6')}\n${id('7')}\n${id('8')}\n`,JSON.stringify(extra));
  assert.equal(existsSync(join(m.dir,'.gtmworks-pulled-new')),false,JSON.stringify(extra));
 }
 // With nothing recorded since, no run asks the installer to clean up.
 m.clear();
 ok(m.gtmworks(['updater'],{extra:busy}));
 assert.deepEqual(m.installer(),[]);
});

// #2889: quiet means 60 minutes with no person's action and no Agent working.
test('a person\'s action within the hour keeps a due automatic update waiting, and the log says why in one line', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=600');
 m.idle();
 for(const run of [1,2]) {
  m.clear(); m.clearUpdates();
  const waited=m.gtmworks(['updater']);
  ok(waited,`run ${run}`);
  assert.deepEqual(m.updates(),['read ','read '],`run ${run}`);
  assert.deepEqual(m.installer(),[],`run ${run}`);
  assert.match(waited.stdout,/^The automatic update waits for a quiet hour: someone used gtmworks 10 minutes ago\.$/m);
 }
 assert.equal(m.file('.gtmworks-updater.log').split('\n').filter(line=>line.startsWith('The automatic update waits')).length,1,'one line, not one a run');
 assert.match(m.file('.gtmworks-auto-due'),/^[0-9]+\n$/);
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: on\. Automatic updates: on, waiting for a quiet hour \(last use 10 minutes ago\)\.$/m);
 // The app writes the time of use at most once a minute, so an hour as it reads is not yet the whole hour.
 m.setRow('button=t auto=t state=idle used=3600');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ']);
 // The hour passes with no one using it: the update runs, and the log keeps no wait line.
 m.setRow('button=t auto=t state=idle used=3660');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.doesNotMatch(m.file('.gtmworks-updater.log'),/waits for a quiet hour/);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-due')),false);
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: on\. Automatic updates: on\.$/m);
 // A shortened quiet hour, for tests.
 m.setRow('button=t auto=t state=idle used=80');
 m.idle();
 rmSync(join(m.dir,'.gtmworks-auto-checked'),{force:true});
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{GTMWORKS_UPDATE_QUIET_WAIT:'10'}}));
 assert.deepEqual(m.updates(),['read ','read ','checked ']);
});

test('an Engine with an Agent working keeps the automatic update waiting, with no limit but the fallback, and for an hour after', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const busy={BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'};
 // One clock for the test and every updater run (#3138): time passes only where the test moves it.
 const seen=m.freeze();
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-6*3600}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:busy}));
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: an Agent is working \(Engine gtmworks-engine-first: 1 Agent working\)\.$/m);
 assert.equal(m.file('.gtmworks-busy-at'),`${seen}\n`,'the time it was last seen working');
 // The Agent is done: the hour counts from when it was last seen working.
 const waits=(log,label)=>{
  m.clear(); m.clearUpdates();
  ok(m.gtmworks(['updater']),label);
  assert.deepEqual(m.updates(),['read ','read '],label);
  assert.match(m.file('.gtmworks-updater.log'),log,label);
  assert.equal(m.file('.gtmworks-busy-at'),`${seen}\n`,`${label}: idle runs do not renew the hour`);
 };
 waits(/^The automatic update waits for a quiet hour: the Engines have been idle for 0 minutes, 60 minutes to go\.$/m,'the same instant');
 // The minutes are whole minutes, counted down: one second on, 59 are left to go (the CI failure, when a real second
 // passed between the runs), and one second before the hour, 0.
 m.tick(1);
 waits(/^The automatic update waits for a quiet hour: the Engines have been idle for 0 minutes, 59 minutes to go\.$/m,'a second on');
 m.freeze(seen+3599);
 waits(/^The automatic update waits for a quiet hour: the Engines have been idle for 59 minutes, 0 minutes to go\.$/m,'a second before the hour');
 // At the hour, with no work seen since, the update runs.
 m.freeze(seen+3600);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 // No more going ahead over a busy Engine after 60 minutes.
 assert.doesNotMatch(getText,/goes ahead over a busy Engine/);
});

// #2889: the Engines count as quiet only once the updater has watched them idle for the hour.
test('with automatic updates just turned on, the Engines are watched idle for an hour before an update runs', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const begun=m.freeze();
 m.setRow('button=t auto=t state=idle used=');
 m.clear(); m.clearUpdates();
 const waited=m.gtmworks(['updater']);
 ok(waited);
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(waited.stdout,/^The automatic update waits for a quiet hour: the Engines have been idle for 0 minutes, 60 minutes to go\.$/m);
 assert.equal(m.file('.gtmworks-busy-at'),`${begun}\n`,'the watch begins now');
 // Turned off and on again, the watch begins again.
 m.idle();
 m.setRow('button=t auto=f state=idle used=');
 ok(m.gtmworks(['updater']));
 assert.equal(existsSync(join(m.dir,'.gtmworks-busy-at')),false);
});

test('an update due for 24 hours with no quiet hour runs at 04:00, once no Agent works and no one acted in 5 minutes', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 // The test and the updater read one clock (#3138), so the hour and the 25 hours are the same for both.
 m.freeze();
 const hour=m.hour();
 // The hour as a person writes it, 4 rather than 04, is read the same.
 const unpadded=String(Number(hour));
 const other=m.hour(12);
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-25*3600}\n`);
 const run=(row,extra={})=>{ m.setRow(row); m.clear(); m.clearUpdates(); ok(m.gtmworks(['updater'],{extra}),row); };
 // An hour written with a leading zero, as `date +%H` writes it, is read in base ten.
 const zeroed=hour==='08'?'09':'08';
 run('button=t auto=t state=idle used=900',{GTMWORKS_UPDATE_FALLBACK_HOUR:zeroed});
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`so it runs at ${zeroed}:00 once no Agent is working\\.$`,'m'));
 // Not the hour yet: it waits, and says when it will run.
 run('button=t auto=t state=idle used=900',{GTMWORKS_UPDATE_FALLBACK_HOUR:other});
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`^The automatic update waits for a quiet hour: someone used gtmworks 15 minutes ago\\. It has waited 25 hours 0 minutes, so it runs at ${other}:00 once no Agent is working\\.$`,'m'));
 // The hour, but an Agent is working: it waits for the turn to end.
 run('button=t auto=t state=idle used=900',{GTMWORKS_UPDATE_FALLBACK_HOUR:hour,BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'});
 assert.deepEqual(m.updates(),['read ','read ']);
 // The hour, no Agent working, but a person acted 2 minutes ago.
 run('button=t auto=t state=idle used=120',{GTMWORKS_UPDATE_FALLBACK_HOUR:hour});
 assert.deepEqual(m.updates(),['read ','read ']);
 // Less than the 24 hours (lengthened here): no fallback.
 run('button=t auto=t state=idle used=900',{GTMWORKS_UPDATE_FALLBACK_HOUR:hour,GTMWORKS_UPDATE_FALLBACK_WAIT:'100000'});
 assert.deepEqual(m.updates(),['read ','read ']);
 // The hour, every Engine idle (the one that worked an hour within the quiet hour), no one in the last 5 minutes: it
 // runs, and the log says why.
 run('button=t auto=t state=idle used=900',{GTMWORKS_UPDATE_FALLBACK_HOUR:unpadded});
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`^The automatic update runs at ${hour}:00: it waited 25 hours 0 minutes without a quiet hour, and no Agent is working\\.$`,'m'));
});

// #2889 (ADR 0058, one failure then a pause): a quiet install whose newest release fails is not updated again every minute.
test('a failed update, automatic or Update now, holds the automatic update for an hour from when it failed', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 m.clear(); m.clearUpdates();
 const failed=m.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0')}});
 assert.equal(failed.status,1);
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','failed v1.2.3']);
 assert.match(m.file('.gtmworks-auto-failed'),/^[0-9]+\n$/);
 // The next run, still quiet: nothing is asked, and no backup is taken.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0')}}));
 assert.deepEqual(m.updates(),['read ']);
 assert.deepEqual(m.installer(),[]);
 // An hour on, the update is asked again.
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 // A failed Update now holds the automatic update for the hour too, counted from when it failed.
 const asked=machine(t);
 ok(asked.line(['--version','v1.2.3']));
 asked.setRow('button=t auto=t state=requested used=');
 asked.idle();
 assert.equal(asked.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0')}}).status,1);
 assert.match(asked.file('.gtmworks-auto-failed'),/^[0-9]+\n$/);
 asked.setRow('button=t auto=t state=idle used=');
 asked.clear(); asked.clearUpdates();
 ok(asked.gtmworks(['updater']));
 assert.deepEqual(asked.updates(),['read ']);
 assert.deepEqual(asked.installer(),[]);
});

// #1596: an update a held install lock stops deploys nothing, so it stays due with the time it has waited.
test('an automatic update stopped at the install lock stays due, and the next free run goes ahead', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 const start=Math.floor(Date.now()/1000)-120;
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${start}\n`);
 const install=await holdLock(t,join(m.dir,'.install.lock'));
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{INSTALL_LOCK_WAIT:'1'}}));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read '],'asked once more before the backup, which met the lock');
 assert.equal(Number(m.file('.gtmworks-auto-due').trim()),start,'the time it has been due is kept');
 assert.deepEqual(m.installer(),[],'the installer stopped at its lock');
 await install.release();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-due')),false);
});

test('an install with no Engine to ask does not hold an automatic update, and Update now never waits', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 // No Engine runs and the check itself gets no answer: nothing is there to cut, so the update runs.
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_FAIL:'1'}}));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.doesNotMatch(m.file('.gtmworks-updater.log'),/waits for a quiet hour/);
 // A person's Update now is their own moment: neither a working Agent nor a person's use a minute ago is asked about.
 const asked=machine(t);
 ok(asked.line(['--version','v1.2.3']));
 asked.setRow('button=t auto=t state=requested used=60');
 asked.clear(); asked.clearUpdates();
 ok(asked.gtmworks(['updater'],{extra:{BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(asked.updates(),['read ','updating ','updated v1.10.0']);
 assert.doesNotMatch(asked.docker(),/engines-busy\.mjs/);
 assert.doesNotMatch(asked.file('.gtmworks-updater.log'),/waits for a quiet hour/);
});

// #3096: the updater read each Engine's saved count (GET /health/detailed), which can stay at 1 after the last Agent
// finished, so a stale count renewed the quiet hour for ever. It now asks each Engine's own live work report, inside the
// Engine, and the saved count speaks only when that answer cannot be had.
const engineFolder=(m,name='first',key='k'.repeat(64))=>{
 mkdirSync(join(m.dir,'.engines',name),{recursive:true});
 writeFileSync(join(m.dir,'.engines',name,'.env'),`ENGINE_NAME=gtmworks-engine-${name}\nENGINE_KEY=${key}\n`);
};
const liveIdle=JSON.stringify({home:'/opt/data',before:{kind:'hermes-gateway',pid:202,start_time:7,hermes_home:'/opt/data'},work:{pid:202,active_agents:0,kinds:{}},after:{kind:'hermes-gateway',pid:202,start_time:7,hermes_home:'/opt/data'}});
const staleNote='Note: Engine gtmworks-engine-first is idle on its live check, though its saved count says 1 Agent working';
test('an Engine idle on its live check lets the quiet hour pass however its saved count stays, and the log names the mismatch (#3096)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 engineFolder(m);
 const asked=join(m.root,'asked'), probe=join(m.root,'probe');
 const live={LIVE_WORK:liveIdle,BUSY_ENGINES:staleNote,ENGINES_ASKED:asked,PROBE_SEEN:probe};
 m.setRow('button=t auto=t state=idle used=');
 // One clock for the test and the updater (#3138), so 50 minutes idle stay 50, and 10 to go stay 10.
 m.freeze();
 // The previous failure: the saved count alone, read as work, renews the quiet hour run after run.
 writeFileSync(join(m.dir,'.gtmworks-busy-at'),`${m.now()-3000}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.equal(m.file('.gtmworks-busy-at'),`${m.now()}\n`,'work renews the quiet hour');
 // Now the live check says idle while the saved count still says 1: the hour counts on, and the log says how long is
 // left and which signals disagree.
 writeFileSync(join(m.dir,'.gtmworks-busy-at'),`${m.now()-3000}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:live}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.equal(m.file('.gtmworks-busy-at'),`${m.now()-3000}\n`,'a live idle answer does not renew the quiet hour');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: the Engines have been idle for 50 minutes, 10 minutes to go\. Signals that disagree: Engine gtmworks-engine-first is idle on its live check, though its saved count says 1 Agent working\.$/m);
 assert.match(m.gtmworks(['status']).stdout,/^Why it waits: the Engines have been idle for 50 minutes, 10 minutes to go\. Signals that disagree: /m);
 // The Engine was asked live, inside it, as its own user: its name and key on one line, the live answer last, the port
 // empty. The probe asks identify, then active-work with no profile, then identify again, and keeps only kinds.
 assert.match(m.docker(),/^exec -i -u hermes gtmworks-engine-first \/opt\/hermes\/\.venv\/bin\/python -$/m);
 assert.equal(readFileSync(asked,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\t${liveIdle}`);
 const sent=readFileSync(probe,'utf8');
 assert.match(sent,/query_gateway_control\(home, "identify"[^\n]*\n[\s\S]*query_gateway_control\(home, "active-work", timeout=8\)\nafter = who\(\)/);
 assert.doesNotMatch(sent,/profile|goal|session/,'the query is the unscoped one, and nothing of the work but its kind leaves the Engine');
 // The hour has passed on live idle answers alone: the next eligible run updates, with nobody stepping in.
 m.tick(600);
 rmSync(asked);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:live}));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 // Asked again right before the backup and right before the switch (#3079), each time live.
 assert.equal(readFileSync(asked,'utf8').split('\n').filter(Boolean).length,4);
});

test('an Engine whose work cannot be known holds the automatic update and its fallback; one that is stopped holds nothing (#3096)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 engineFolder(m);
 const unverified='Unverified: Engine gtmworks-engine-first: its live check did not answer, and its saved count alone is no proof it is idle';
 // The test and the updater read one clock (#3138), so the fallback hour is the updater's hour.
 const at=m.freeze();
 m.setRow('button=t auto=t state=idle used=');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_ENGINES:unverified}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: an Engine's work could not be checked \(Engine gtmworks-engine-first: its live check did not answer, and its saved count alone is no proof it is idle\)\.$/m);
 assert.equal(m.file('.gtmworks-busy-at'),`${at}\n`,'an Engine not known to be idle renews the quiet hour');
 // Due for 24 hours, at the fallback hour: an Engine not checked live whose saved count says an Agent works holds it.
 const hour=m.hour();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${at-25*3600}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_ENGINES:'Unverified: Engine gtmworks-engine-first: its live check did not answer, and its saved count says 1 Agent working',GTMWORKS_UPDATE_FALLBACK_HOUR:hour}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 // One that answers neither way (its gateway down, its container paused) holds the quiet hour but not the fallback, so no
 // Engine can hold the install's updates for good.
 const fallen=machine(t);
 ok(fallen.line(['--version','v1.2.3']));
 fallen.freeze(at);
 engineFolder(fallen);
 fallen.setRow('button=t auto=t state=idle used=');
 writeFileSync(join(fallen.dir,'.gtmworks-auto-due'),`${at-25*3600}\n`);
 fallen.clear(); fallen.clearUpdates();
 ok(fallen.gtmworks(['updater'],{extra:{BUSY_ENGINES:unverified,GTMWORKS_UPDATE_FALLBACK_HOUR:hour}}));
 assert.deepEqual(fallen.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 // What follows asks the quiet hour alone: the update is due from now, not for 24 hours, so the fallback hour (04:00 by
 // default) has no say whatever the hour the test runs at (#3138).
 rmSync(join(m.dir,'.gtmworks-auto-due'));
 // The app that reads the answers does not answer: a running Engine is not known to be idle.
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{BUSY_FAIL:'1',LIVE_WORK:liveIdle}}));
 assert.deepEqual(m.updates(),['read ','read ']);
 assert.match(m.file('.gtmworks-updater.log'),/an Engine's work could not be checked \(Engine gtmworks-engine-first: the app did not answer to read its check\)/);
 // Only a container Docker names stopped is stopped: one restarting, or one Docker could not be asked about, may run again,
 // so it is handed on as not answering, never as stopped.
 for(const extra of [{ENGINE_RESTARTING:'gtmworks-engine-first'},{ENGINE_UNKNOWN:'gtmworks-engine-first'}]) {
  const asked=join(m.root,'asked-unknown');
  rmSync(asked,{force:true});
  m.idle();
  m.clear(); m.clearUpdates();
  ok(m.gtmworks(['updater'],{extra:{...extra,BUSY_ENGINES:unverified,ENGINES_ASKED:asked}}),JSON.stringify(extra));
  assert.equal(readFileSync(asked,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\t`,JSON.stringify(extra));
  assert.doesNotMatch(m.docker(),/\/opt\/hermes\/\.venv\/bin\/python/,JSON.stringify(extra));
 }
 // A temp folder the updater cannot make does not skip the check: each Engine is asked in turn, its answer handed on.
 const noTemp=join(m.root,'asked-no-temp');
 m.idle();
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{TMPDIR:join(m.root,'no-such-folder'),LIVE_WORK:liveIdle,BUSY_ENGINES:unverified,ENGINES_ASKED:noTemp}}));
 assert.equal(readFileSync(noTemp,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\t${liveIdle}`);
 assert.deepEqual(m.updates(),['read ','read ']);
 // A stopped Engine is not asked inside, and holds nothing, whether or not the app answers.
 for(const extra of [{},{BUSY_FAIL:'1'}]) {
  const down=machine(t);
  ok(down.line(['--version','v1.2.3']));
  engineFolder(down);
  const asked=join(down.root,'asked');
  down.setRow('button=t auto=t state=idle used=');
  down.idle();
  down.clear(); down.clearUpdates();
  ok(down.gtmworks(['updater'],{extra:{...extra,ENGINE_STOPPED:'gtmworks-engine-first',ENGINES_ASKED:asked}}),JSON.stringify(extra));
  assert.doesNotMatch(down.docker(),/\/opt\/hermes\/\.venv\/bin\/python/);
  assert.equal(readFileSync(asked,'utf8').split('\n')[0],`gtmworks-engine-first\t${'k'.repeat(64)}\t\tstopped`);
  assert.deepEqual(down.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0'],JSON.stringify(extra)+down.file('.gtmworks-updater.log'));
 }
});

test('an Engine whose work cannot be known once the backup has begun holds the switch, and Update now never asks the Engines (#3096)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 engineFolder(m);
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const later=join(m.root,'busy-later');
 const held=m.gtmworks(['updater'],{extra:{LIVE_WORK:liveIdle,BUSY_LATER:later,AT_BACKUP:`echo 'Unverified: Engine gtmworks-engine-first: its live check answered from another gateway, and its saved count alone is no proof it is idle' > '${later}'`}});
 ok(held);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup']);
 // gtmworks status says why, as the updater's last line says it.
 assert.match(m.gtmworks(['status']).stdout,/^Why it waits: an Engine's work could not be checked after it was decided \(/m);
 assert.match(held.stdout,/^The automatic update waits: an Engine's work could not be checked after it was decided \(Engine gtmworks-engine-first: its live check answered from another gateway, and its saved count alone is no proof it is idle\)\. Nothing was switched/m);
 // Update now is a person's own moment: no Engine is asked, live or saved.
 const asked=machine(t);
 ok(asked.line(['--version','v1.2.3']));
 engineFolder(asked);
 asked.setRow('button=t auto=t state=requested used=60');
 asked.clear(); asked.clearUpdates();
 ok(asked.gtmworks(['updater'],{extra:{LIVE_WORK:liveIdle,BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working (1 delegation, on its live check)'}}));
 assert.deepEqual(asked.updates(),['read ','updating ','updated v1.10.0']);
 assert.doesNotMatch(asked.docker(),/engines-busy\.mjs|\/opt\/hermes\/\.venv\/bin\/python/);
});

// #3079: an automatic update is decided while the install is quiet, then downloads and backs up before it switches,
// which takes minutes. A Member who comes back or an Agent that begins working meanwhile holds the switch: the release
// that runs keeps serving as it was, the update stays due with the time it has waited, and no failure pauses it.
test('an automatic update holds its switch when someone comes back or an Agent begins working after it was decided', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const due=Math.floor(Date.now()/1000)-300;
 // Each case takes its own backup: none starts with one an earlier wait kept (#4451).
 const quiet=()=>{ rmSync(join(m.dir,'.gtmworks-deferred-backup'),{force:true}); m.setRow('button=t auto=t state=idle used=7200'); m.idle(); writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${due}\n`); m.clear(); m.clearUpdates(); };
 const comeBack=`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`;
 // A Member comes back while the backup copies: the backup is kept, nothing is switched.
 quiet();
 const back=m.gtmworks(['updater'],{extra:{AT_BACKUP:comeBack}});
 ok(back);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup'],'it backed up, and did not switch');
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read '],'asked before and after the backup; no updated, no failed');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.match(back.stdout,new RegExp(`^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\\. Nothing was switched: gtmworks v1\\.2\\.3 keeps serving as it was\\. The backup it took is kept: ${m.dir.replaceAll('/','\\/')}\\/backups\\/gtmworks-test\\.tgz$`,'m'));
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 assert.equal(m.file('.gtmworks-auto-due'),`${due}\n`,'it stays due, with the time it has waited');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a held update is not a failed one');
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: on\. Automatic updates: on, waiting for a quiet hour \(last use 0 minutes ago\)\.$/m);
 // The next run waits for a quiet hour again, as for any person's use.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer(),[]);
 // A Member who comes back while the release downloads holds it before the backup: nothing is copied or held.
 quiet();
 const early=m.gtmworks(['updater'],{extra:{AT_PULL:comeBack}});
 ok(early);
 assert.deepEqual(m.installer(),[],'no backup, no switch');
 assert.match(early.stdout,/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\. Nothing was switched: gtmworks v1\.2\.3 keeps serving as it was\.$/m);
 // An Agent that begins working while the backup copies holds it too, and the quiet hour counts again from then.
 quiet();
 const busyLater=join(m.root,'busy-later');
 const working=m.gtmworks(['updater'],{extra:{BUSY_LATER:busyLater,AT_BACKUP:`echo 'Engine gtmworks-engine-first: 1 Agent working' > '${busyLater}'`}});
 ok(working);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup']);
 assert.match(working.stdout,/^The automatic update waits: an Agent began working after it was decided \(Engine gtmworks-engine-first: 1 Agent working\)\. Nothing was switched: gtmworks v1\.2\.3 keeps serving as it was\. The backup it took is kept: /m);
 assert.ok(Number(m.file('.gtmworks-busy-at'))>=Math.floor(Date.now()/1000)-60,'the Engines count as busy from now');
 rmSync(busyLater);
 // Still quiet through the backup: it switches.
 quiet();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup','update']);
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 // Update now is the install owner's own moment (ADR 0058): someone coming back during its backup does not hold it.
 const asked=machine(t);
 ok(asked.line(['--version','v1.2.3']));
 asked.setRow('button=t auto=t state=requested used=7200');
 asked.clear(); asked.clearUpdates();
 ok(asked.gtmworks(['updater'],{extra:{AT_BACKUP:comeBack,BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(asked.installer().map(line=>line.split(' ')[1]),['backup','update']);
 assert.deepEqual(asked.updates(),['read ','updating ','updated v1.10.0']);
 assert.doesNotMatch(asked.docker(),/engines-busy\.mjs/);
 // Nor does a person's own gtmworks update.
 const own=machine(t);
 ok(own.line(['--version','v1.2.3']));
 own.setRow('button=t auto=t state=idle used=0');
 own.clear();
 ok(own.gtmworks(['update'],{extra:{BUSY_ENGINES:'Engine gtmworks-engine-first: 1 Agent working'}}));
 assert.deepEqual(own.installer().map(line=>line.split(' ')[1]),['backup','update']);
});

// #3116: an automatic update asks twice whether the install is still quiet (#3079), and the installer after the last
// asking recreates the Engines. Every image the installer runs before that, the work sandbox image and the Engine image
// above all, is downloaded before the first asking, so no download is left between the last one and the Engines'
// recreation, where a Turn begun meanwhile would be cut. A person's own update downloads them in its installer, as before.
test('an automatic update downloads its work sandbox and Engine images before it last asks whether the install is quiet', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.freeze();
 m.setRow('button=t auto=t state=idle used=7200'); m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-300}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.installer().map(line=>line.split(' ')[1]),['backup','update']);
 const steps=m.docker().split('\n').filter(Boolean);
 const lastAsked=steps.findLastIndex(step=>step.includes('scripts/engines-busy.mjs'));
 assert.ok(lastAsked>0,'it asked the Engines');
 const pulled=image=>steps.findIndex(step=>step===`pull ${image}`);
 for(const image of [ref('v1.10.0'),sandboxRef('v1.10.0'),engineRef,alpineRef]) {
  assert.ok(pulled(image)>=0&&pulled(image)<lastAsked,`${image} is downloaded before the last asking`);
 }
 // Before the first asking too, so a download that fails changes nothing and keeps nobody waiting.
 const firstAsked=steps.findIndex((step,at)=>at>pulled(ref('v1.10.0'))&&step.includes('scripts/engines-busy.mjs'));
 assert.ok(firstAsked<lastAsked,'asked twice after the release was downloaded');
 for(const image of [sandboxRef('v1.10.0'),engineRef,alpineRef]) assert.ok(pulled(image)<firstAsked,`${image} is downloaded before the first asking`);
 assert.deepEqual(steps.slice(lastAsked+1).filter(step=>/^(pull|build|compose (pull|build))\b/.test(step)),[],'no download or build after the last asking');
 // #3195: each is pinned by digest, so one Docker already holds is not asked of the registry again, and a warm host's
 // update neither waits on it nor fails while it does not answer. An image Docker lacks is still downloaded.
 const warm=machine(t);
 ok(warm.line(['--version','v1.2.3']));
 warm.freeze();
 warm.setRow('button=t auto=t state=idle used=7200'); warm.idle();
 writeFileSync(join(warm.dir,'.gtmworks-auto-due'),`${warm.now()-300}\n`);
 warm.clear(); warm.clearUpdates();
 ok(warm.gtmworks(['updater'],{extra:{HELD_IMAGES:`${engineRef} ${alpineRef}`}}));
 assert.deepEqual(warm.installer().map(line=>line.split(' ')[1]),['backup','update']);
 const warmSteps=warm.docker().split('\n').filter(Boolean);
 for(const image of [engineRef,alpineRef]) assert.ok(!warmSteps.includes(`pull ${image}`),`${image}, already held, is not downloaded again`);
 assert.ok(warmSteps.includes(`pull ${sandboxRef('v1.10.0')}`),'the work sandbox image it lacks is still downloaded');
 // #3212: one Docker holds for another platform than the one it runs could not start here, so it is downloaded.
 const foreign=machine(t);
 ok(foreign.line(['--version','v1.2.3']));
 foreign.freeze();
 foreign.setRow('button=t auto=t state=idle used=7200'); foreign.idle();
 writeFileSync(join(foreign.dir,'.gtmworks-auto-due'),`${foreign.now()-300}\n`);
 foreign.clear(); foreign.clearUpdates();
 ok(foreign.gtmworks(['updater'],{extra:{HELD_IMAGES:`${engineRef} ${alpineRef}`,HELD_PLATFORM:'linux/arm64'}}));
 const foreignSteps=foreign.docker().split('\n').filter(Boolean);
 for(const image of [engineRef,alpineRef]) assert.ok(foreignSteps.includes(`pull ${image}`),`${image}, held for another platform, is downloaded`);
 // A person's own update is unchanged: its installer downloads them.
 const own=machine(t);
 ok(own.line(['--version','v1.2.3']));
 own.clear();
 ok(own.gtmworks(['update']));
 assert.doesNotMatch(own.docker(),new RegExp(`^pull ${engineRef.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`,'m'));
});

// #3084: an automatic update that waits after its backup keeps that archive, and a try 2 hours on backs up again (#4451).
// A try that waits again for the same target with a newer archive removes the one the earlier wait kept; an archive taken
// by hand, or by a wait for another target, is never removed.
test('automatic updates that wait after their backup leave one archive for their target, not one per try', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const byHand='gtmworks-20261212T090000Z-99.tgz';
 writeFileSync(join(backups,byHand),'');
 writeFileSync(join(backups,'my-own-copy.tgz'),'');
 m.freeze();
 const comeBack=`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`;
 const waitAgain=name=>{
  m.tick(7200);
  m.setRow('button=t auto=t state=idle used=7200'); m.idle(); writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-300}\n`); m.clear(); m.clearUpdates();
  const run=m.gtmworks(['updater'],{extra:{AT_BACKUP:comeBack,BACKUP_NAME:name}});
  ok(run);
  assert.match(run.stdout,new RegExp(`The backup it took is kept: .*${name.replaceAll('.','\\.')}$`,'m'));
  return run;
 };
 const first='gtmworks-20261213T100000Z-101.tgz', second='gtmworks-20261213T110000Z-102.tgz', third='gtmworks-20261213T120000Z-103.tgz';
 waitAgain(first);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,first,'my-own-copy.tgz'].sort());
 waitAgain(second);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,second,'my-own-copy.tgz'].sort(),'the earlier wait\'s archive went');
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`^The backup an earlier wait kept for v1\\.10\\.0 is removed: .*${first.replaceAll('.','\\.')}$`,'m'));
 waitAgain(third);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,third,'my-own-copy.tgz'].sort());
 // A wait recorded for another target is not this one's: its archive stays.
 writeFileSync(join(m.dir,'.gtmworks-deferred-backup'),`v1.9.0\n${join(backups,third)}\n`);
 const fourth='gtmworks-20261213T130000Z-104.tgz';
 waitAgain(fourth);
 assert.deepEqual(readdirSync(backups).sort(),[byHand,third,fourth,'my-own-copy.tgz'].sort());
 // A record that names an archive gtmworks did not name (a person's own file) never removes it.
 writeFileSync(join(m.dir,'.gtmworks-deferred-backup'),`v1.10.0\n${join(backups,'my-own-copy.tgz')}\n`);
 const fifth='gtmworks-20261213T140000Z-105.tgz';
 waitAgain(fifth);
 assert.ok(readdirSync(backups).includes('my-own-copy.tgz'));
});

// #4451: a backup takes about 20 minutes on a large install, so an update that waited after it uses it on a later try
// instead of taking another, while it is less than 2 hours old and is still a backup of what runs.
// A machine whose automatic update to the newest release waited: a Member came back in the 20 minutes its backup took.
function waited(t,from='v1.2.3',options) {
 const m=machine(t,options);
 ok(m.line(['--version',from]));
 m.freeze();
 const quiet=()=>{ m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear(); m.clearUpdates(); };
 const comeBack=`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`;
 const [kept,second]=['gtmworks-20261223T060000Z-101.tgz','gtmworks-20261223T080000Z-102.tgz'].map(name=>join(m.dir,'backups',name));
 quiet();
 const takenAt=m.now();
 const held=m.gtmworks(['updater'],{extra:{BACKUP_NAME:'gtmworks-20261223T060000Z-101.tgz',AT_BACKUP:`${comeBack}; echo ${takenAt+1200} > "$CLOCK_FILE"`}});
 ok(held);
 assert.deepEqual(m.steps(),['backup'],'the first try backed up, and waited');
 assert.match(held.stdout,/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 quiet();
 // AT_CHECK is what happens while a try reads the kept archive whole, between its two askings.
 writeFileSync(join(m.root,'bin/sha256sum'),`#!/bin/sh\n[ -z "\${AT_CHECK:-}" ] || sh -c "$AT_CHECK"\nexec '${join(tools,'sha256sum')}' "$@"\n`,{mode:0o755});
 // The next run of the updater in a quiet install; a backup it takes is the second one.
 const next=(extra={})=>m.gtmworks(['updater'],{extra:{BACKUP_NAME:'gtmworks-20261223T080000Z-102.tgz',TZ:'UTC',...extra}});
 return {m,quiet,comeBack,kept,second,takenAt,next};
}
// A moment as a person reads it on a server that keeps UTC.
const utc=seconds=>`${new Date(seconds*1000).toISOString().slice(0,16).replace('T',' ')} UTC`;

test('an automatic update that waited after its backup switches on the next quiet try with that backup', t => {
 const {m,kept,takenAt,next}=waited(t);
 ok(next());
 assert.deepEqual(m.steps(),['update'],'no second backup');
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 const log=m.file('.gtmworks-updater.log');
 assert.match(log,new RegExp(`^Backup: ${kept}$`,'m'));
 assert.equal(log.trim().split('\n').at(-1),`To go back to v1.2.3, with the data of the backup taken at ${utc(takenAt)}: gtmworks restore '${kept}' --version v1.2.3`);
 // Used, it is the way back from v1.10.0: no later wait takes it for one it kept, and removes it.
 assert.equal(existsSync(join(m.dir,'.gtmworks-deferred-backup')),false);
 assert.ok(existsSync(kept));
});

test('a kept backup is used until it is 2 hours old, by a newer release too, and waiting again never makes it younger', t => {
 // A release published meanwhile is updated to with it: the archive belongs to the release that runs.
 const newer=waited(t,'v1.2.3',{list:['v1.2.3','v1.3.0']});
 writeFileSync(join(newer.m.env.FIXTURE,'releases.json'),JSON.stringify([{tag_name:'v1.3.0'},{tag_name:'v1.10.0'}]));
 newer.m.freeze(newer.takenAt+7199); newer.quiet();
 ok(newer.next());
 assert.deepEqual(newer.m.steps(),['update']);
 assert.equal(newer.m.file('.gtmworks-version'),'v1.10.0\n');
 // An Agent that begins working after the try began, before the switch, still holds it; the try reads the archive between.
 const {m,quiet,kept,second,takenAt,next}=waited(t);
 const busyLater=join(m.root,'busy-later');
 m.freeze(takenAt+3600); quiet();
 const working=next({BUSY_LATER:busyLater,AT_CHECK:`echo 'Engine gtmworks-engine-first: 1 Agent working' > '${busyLater}'`});
 ok(working);
 assert.deepEqual(m.steps(),[],'no backup, no switch');
 assert.match(working.stdout,new RegExp(`^The automatic update waits: an Agent began working after it was decided \\(Engine gtmworks-engine-first: 1 Agent working\\)\\. .* The backup it took is kept: ${kept}$`,'m'));
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 rmSync(busyLater);
 // 2 hours after it was taken, not after the last wait, it is too old: the try backs up again.
 m.freeze(takenAt+7200); quiet();
 ok(next());
 assert.deepEqual(m.steps(),['backup','update']);
 assert.match(m.file('.gtmworks-updater.log'),new RegExp(`^Backup: ${second}$`,'m'));
});

test('a kept backup that is no longer of what runs, or not the file that was kept, is not used: the update backs up again', t => {
 for(const [why,from,change] of [
  ['the running release changed','v1.3.0',({m})=>ok(m.gtmworks(['update','--version','v1.3.1'],{extra:{BACKUP_NAME:'gtmworks-20261223T070000Z-103.tgz'}}))],
  ['a migration was applied','v1.2.3',({m})=>writeFileSync(m.env.DB_FILE,'001.sql\n002.sql\n')],
  ['an Add-on applied its migrations','v1.2.3',({m})=>writeFileSync(m.env.ADDON_FILE,'0001_boards.sql\n')],
  ['a restore made the data anew','v1.2.3',({m})=>{ writeFileSync(`${m.env.DB_FILE}.created`,'anew\n'); writeFileSync(join(m.dir,'.gtmworks-data'),'anew\n'); }],
  ['the file is gone','v1.2.3',({kept})=>rmSync(kept)],
  ['the file was altered','v1.2.3',({kept})=>writeFileSync(kept,'altered')],
  // A wait of a release from before #4451 recorded only the target and the archive.
  ['the record is from before #4451','v1.2.3',({m,kept})=>writeFileSync(join(m.dir,'.gtmworks-deferred-backup'),`v1.10.0\n${kept}\n`)],
 ]) {
  const setup=waited(t,from);
  change(setup);
  setup.quiet();
  ok(setup.next(),why);
  assert.deepEqual(setup.m.steps(),['backup','update'],why);
  assert.match(setup.m.file('.gtmworks-updater.log'),new RegExp(`^Backup: ${setup.second}$`,'m'),why);
 }
});

test('an automatic update that waits for the install lock after its backup keeps it for the next run', t => {
 const {m,quiet,next}=waited(t);
 const mark=join(m.root,'lock-refused');
 // Another install step takes the lock while the try reads the archive, and lets go once the update met it.
 const step=`exec 8>>'${join(m.dir,'.install.lock')}'; flock 8; { until [ -e '${mark}' ]; do sleep 0.1; done; } > /dev/null 2>&1 &`;
 const locked=next({AT_CHECK:step,LOCK_REFUSED_MARK:mark,INSTALL_LOCK_WAIT:'1',GTMWORKS_INSTALL_LOCK_WAIT:'10'});
 ok(locked);
 assert.match(locked.stdout,/^Another install step holds the install lock: the update waits for the next run of the updater\.$/m);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 quiet();
 ok(next());
 assert.deepEqual(m.steps(),['update'],'no second backup');
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
});

test('a kept backup is not used once a restore replaced the data, or a Company was added', t => {
 const {m,next}=waited(t);
 // A plain restore keeps the data volume, so only the restore itself can say the data is another.
 const byHand=join(m.dir,'backups/by-hand.tgz');
 writeFileSync(byHand,'');
 ok(m.gtmworks(['restore',byHand]));
 m.clear();
 ok(next());
 assert.deepEqual(m.steps(),['backup','update']);
 // A Company added since: its Engine's key is in a file the restore would replace.
 const added=waited(t);
 ok(added.m.gtmworks(['company','list']));
 assert.ok(existsSync(join(added.m.dir,'.gtmworks-deferred-backup')),'reading the Companies changes nothing');
 ok(added.m.gtmworks(['company','add','--name','Acme']));
 added.m.clear();
 ok(added.next());
 assert.deepEqual(added.m.steps(),['backup','update']);
});
test('Update now and gtmworks update take their own backup when an automatic update kept one', t => {
 const asked=waited(t);
 asked.m.setRow('button=t auto=t state=requested used=0');
 ok(asked.next());
 assert.deepEqual(asked.m.steps(),['backup','update']);
 const own=waited(t);
 ok(own.m.gtmworks(['update']));
 assert.deepEqual(own.m.steps(),['backup','update']);
});

// The new version migrates and never comes up, on a try that uses a kept backup: people wrote to the install since it was
// taken, so what they wrote is saved before the backup is put back, and nothing is put back when it cannot be.
const neverComesUp={FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1'};
const savedFolders=m=>readdirSync(join(m.dir,'backups')).filter(name=>name.startsWith('written-since-backup-'));
test('an update put back from a kept backup first saves what was written since that backup', t => {
 const {m,kept,takenAt,next}=waited(t);
 writeFileSync(`${m.env.DB_FILE}.written`,'a message written after the backup\n');
 const failed=next(neverComesUp);
 assert.equal(failed.status,1);
 assert.deepEqual(m.steps(),['update','save-since','restore','update'],'saved, then put back');
 assert.ok(m.installer().includes(`${hex('a')} restore ${kept}`),m.installer().join('\n'));
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(m.outcomes(),['install restored ']);
 const [name,...more]=savedFolders(m);
 assert.deepEqual(more,[]);
 const folder=join(m.dir,'backups',name);
 assert.equal(readFileSync(join(folder,'database.dump'),'utf8'),`PGDMP\n${readFileSync(join(m.env.FIXTURE,'migrations',hex('a')),'utf8')}the database\na message written after the backup\n`);
 assert.equal(readFileSync(join(folder,'files.tgz'),'utf8'),`files written since ${takenAt}\n`);
 assert.equal(statSync(folder).mode&0o777,0o700);
 assert.equal(statSync(join(folder,'database.dump')).mode&0o777,0o600);
 // The log and the run both say what the running install does not hold, and where it is.
 const said=`The new version did not come up healthy: gtmworks v1.2.3 is back, with the data of the backup taken at ${utc(takenAt)}. What people and Agents wrote since then is not in it: it is saved in ${folder}, the database as it was right before the update in database.dump and the files in files.tgz. What went into the database while the update ran is in neither.`;
 assert.ok(failed.stdout.includes(said),failed.stdout);
 assert.ok(m.file('.gtmworks-updater.log').includes(said));
 assert.equal(existsSync(join(m.dir,'backups/database-before-update.dump')),false,'moved, not copied');
});
test('a kept backup is not put back when what was written since it cannot be saved', t => {
 const {m,kept,takenAt,next}=waited(t);
 const failed=next({...neverComesUp,SAVE_FAILS:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(m.steps(),['update','save-since'],'no restore');
 assert.deepEqual(m.outcomes(),['install unconfirmed ']);
 assert.equal(readFileSync(m.env.DB_FILE,'utf8'),readFileSync(join(m.env.FIXTURE,'migrations',hex('c')),'utf8'),'the data stays as the update left it');
 assert.ok(existsSync(kept));
 const log=m.file('.gtmworks-updater.log');
 for(const text of [failed.stderr,log]) {
  assert.ok(text.includes(`what was written since the backup taken at ${utc(takenAt)} could not be saved`),text);
  assert.ok(text.includes(`To go back to gtmworks v1.2.3 instead, and lose what people and Agents wrote since ${utc(takenAt)}: gtmworks restore '${kept}' --version v1.2.3 --no-backup`),text);
 }
 assert.match(log,/No space left on device/);
 assert.doesNotMatch(failed.stdout,/is back/);
 assert.deepEqual(savedFolders(m),[],'no folder that holds half of it');
 // The copy of the database stays until the install runs a release whole: the repair the message names removes it.
 const dump=join(m.dir,'backups/database-before-update.dump');
 assert.ok(existsSync(dump));
 ok(m.gtmworks(['install']));
 assert.equal(existsSync(dump),false);
});
test('a kept backup whose put-back does not finish still says where what was written since is', t => {
 const {m,next}=waited(t);
 const failed=next({...neverComesUp,RESTORE_FAILS:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(m.outcomes(),['install unconfirmed ']);
 assert.match(failed.stderr,/putting gtmworks v1\.2\.3 back did not finish: run gtmworks install\./);
 // The restore replaced nothing, so what saving the files stopped runs again.
 assert.match(m.docker().slice(m.docker().lastIndexOf('ps -q --filter name=^gtmworks-')),/ start$/m);
 assert.ok(failed.stderr.includes(`is saved in ${join(m.dir,'backups',savedFolders(m)[0])}.`),failed.stderr);
});
test('an update that cannot save the database takes a full backup instead of using a kept one', t => {
 const {m,second,next}=waited(t);
 ok(next({DUMP_FAILS:'1'}));
 assert.deepEqual(m.steps(),['backup','update']);
 const log=m.file('.gtmworks-updater.log');
 assert.match(log,new RegExp(`^Backup: ${second}$`,'m'));
 assert.doesNotMatch(log,/^Using the backup/m);
 assert.deepEqual(readdirSync(join(m.dir,'backups')).filter(name=>name.endsWith('.dump')),[]);
 // Its own fresh backup goes back as before, with nothing to save first.
 const fresh=waited(t);
 const failed=fresh.next({...neverComesUp,DUMP_FAILS:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(fresh.m.steps(),['backup','update','restore','update']);
 assert.match(failed.stdout,/gtmworks v1\.2\.3 is back, with the data from before the update\.$/m);
});
test('someone who comes back while the database is saved holds the update, which removes the copy', t => {
 const {m,comeBack,kept,next}=waited(t);
 ok(next({AT_DUMP:comeBack}));
 assert.deepEqual(m.steps(),[],'nothing switched');
 assert.ok(existsSync(kept));
 assert.deepEqual(readdirSync(join(m.dir,'backups')).filter(name=>name.endsWith('.dump')),[]);
});

test('a failed update shows the version still running: put back by the update, or by the updater from the backup', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 // Its migrations rolled back: the update put v1.2.3 back itself.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const rolled=m.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0')}});
 assert.equal(rolled.status,1);
 assert.deepEqual(m.updates(),['read ','updating ','failed v1.2.3']);
 // #3098: it failed in the new release's installer, and the update put v1.2.3 back itself.
 assert.deepEqual(m.outcomes(),['install restored ']);
 assert.match(rolled.stderr,/The update failed; gtmworks v1\.2\.3 runs\./);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)));
 // Its migrations ran before the new version failed to come up: the updater restores the update's backup with v1.2.3.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const restored=m.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1'}});
 assert.equal(restored.status,1,restored.stdout+restored.stderr);
 assert.ok(m.installer().includes(`${hex('a')} restore ${join(m.dir,'backups/gtmworks-test.tgz')}`),m.installer().join('\n'));
 // The update's own backup is the data from before; the half-started install is not backed up again (it cannot be).
 assert.equal(m.installer().filter(line=>/ backup /.test(line)).length,1,m.installer().join('\n'));
 assert.match(restored.stdout,/gtmworks v1\.2\.3 is back, with the data from before the update\./);
 assert.deepEqual(m.updates(),['read ','updating ','read ','generation ','failed v1.2.3'],'the restore is a new generation before the result is written');
 assert.deepEqual(m.outcomes(),['install restored '],'the backup put back restored it (#3098)');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 // The new version came up healthy and recorded itself, then a later step failed: it stays, and no backup goes back.
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 const late=m.gtmworks(['updater'],{extra:{LATE_FAIL_REF:ref('v1.10.0')}});
 assert.equal(late.status,1);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)),m.installer().join('\n'));
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 assert.match(late.stderr,/came up healthy, then the update stopped on a later step/);
 ok(m.gtmworks(['restore',join(m.dir,'backups/gtmworks-test.tgz'),'--version','v1.2.3','--yes']),'back to v1.2.3 for the next case');
 // An update still marked running when an updater starts was stopped with the machine: it is failed, nothing runs.
 m.setRow('button=t auto=f state=updating used=');
 rmSync(join(m.dir,'.gtmworks-auto-failed'),{force:true});
 m.clear(); m.clearUpdates();
 writeFileSync(join(m.dir,'.gtmworks-update-progress'),'start 1 2 engines\n');
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','failed v1.2.3']);
 // #3098: it stopped in the stage it last reported, and nothing tells whether the previous version serves again.
 assert.deepEqual(m.outcomes(),['start unconfirmed interrupted']);
 assert.deepEqual(m.installer(),[]);
 // That failure holds the automatic update for an hour, as any failed update does (#2923).
 assert.match(m.file('.gtmworks-auto-failed'),/^[0-9]+\n$/);
 m.setRow('button=t auto=t state=failed used=');
 m.idle();
 rmSync(join(m.dir,'.gtmworks-auto-checked'),{force:true});
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ']);
 assert.deepEqual(m.installer(),[]);
 // An hour on, the automatic update runs.
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
});

// #3411: an automatic update whose Engine did not start after its migrations ran stayed on the new release's files, and
// every later run refused until a person ran gtmworks install. The updater finishes it itself in the next quiet hour.
test('an automatic update that failed after its migrations finishes itself in the next quiet hour, and status says it waits to', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const failed=m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0')}});
 assert.equal(failed.status,1,failed.stdout+failed.stderr);
 // The release's files stay, the release from before is what runs, and nothing is put back from the backup.
 assert.match(m.file('install.sh'),new RegExp(`^release_image=${ref('v1.10.0').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}$`,'m'));
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)),m.installer().join('\n'));
 assert.deepEqual(m.outcomes(),['install unconfirmed unfinished'],'the window is told it waits to finish');
 assert.match(failed.stderr,/The updater finishes it in the next quiet hour/);
 // A person's own gtmworks update keeps today's refusal.
 const refused=m.gtmworks(['update']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/an install or update did not finish\. Repair it first with: gtmworks install\. Nothing was changed\./);
 // gtmworks status says the automatic update waits to finish it.
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/Automatic updates: on, waiting to finish the update that stopped [0-9]+ minutes? ago\./);
 // An hour on, someone used gtmworks a minute ago: it waits for the quiet hour, and says why.
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.setRow('button=t auto=t state=failed used=60');
 m.clear(); m.clearUpdates();
 const waiting=m.gtmworks(['updater']);
 ok(waiting);
 assert.deepEqual(m.installer(),[]);
 assert.match(waiting.stdout,/The automatic update waits for a quiet hour: someone used gtmworks 1 minute ago\./);
 // Quiet, then someone comes back while the finish prepares: it is asked again right before it starts anything, and waits.
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const held=m.gtmworks(['updater'],{extra:{AT_DOWNLOAD:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`}});
 ok(held);
 assert.deepEqual(m.installer(),[],'nothing started');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 // Someone comes back while the finish downloads the images its installer runs before the Engines start: those downloads
 // come before the last asking, so it waits too, with nothing started (CodeRabbit, #3434).
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const pulling=m.gtmworks(['updater'],{extra:{AT_PULL:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`}});
 ok(pulling);
 assert.deepEqual(m.installer(),[],'nothing started');
 assert.match(m.docker(),/^pull /m,'it downloaded before it asked');
 // The database's image too, which an install starts before its Engines (CodeRabbit, #3434).
 assert.match(m.docker(),new RegExp(`^pull supabase/postgres:17@sha256:${'f'.repeat(64)}$`,'m'));
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 // Quiet, and the finish fails again: the install records no release while it runs, and none is put back from a backup,
 // since this release's migrations ran; the window is told it still waits to finish (CodeRabbit, #3434).
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 m.clear(); m.clearUpdates();
 const again=m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0')}});
 assert.equal(again.status,1,again.stdout+again.stderr);
 assert.equal(existsSync(join(m.dir,'.install-release')),false);
 assert.ok(!m.installer().some(line=>/ restore /.test(line)),m.installer().join('\n'));
 assert.deepEqual(m.outcomes(),['install unconfirmed unfinished']);
 assert.match(m.gtmworks(['status']).stdout,/Automatic updates: on, waiting to finish the update that stopped [0-9]+ minutes? ago\./);
 writeFileSync(join(m.dir,'.gtmworks-auto-failed'),`${Math.floor(Date.now()/1000)-3600}\n`);
 // Quiet again: the next run finishes the same release with gtmworks install, and the install then records it.
 m.setRow('button=t auto=t state=failed used=7200');
 m.idle();
 m.clear(); m.clearUpdates();
 const finished=m.gtmworks(['updater']);
 ok(finished);
 assert.match(finished.stdout,/The updater runs gtmworks install \(auto\) to finish the update that did not finish/);
 assert.deepEqual(m.installer().map(line=>line.split(' ')[0]),[hex('c')]);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
 assert.deepEqual(m.updates().at(-1),'updated v1.10.0');
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/waiting to finish/);
 // A finish the updater decided on, run after a person finished the update meanwhile, installs nothing over again: it asks
 // again under the install lock (CodeRabbit, #3434).
 m.clear();
 const stale=m.gtmworks(['install'],{extra:{GTMWORKS_FINISH:'yes'}});
 ok(stale);
 assert.match(stale.stdout,/^The update that did not finish was finished meanwhile: nothing to do\.$/m);
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
});

// A database that stopped before this release's migrations has no reason unfinished yet: the failure is still recorded,
// with no reason, never lost (Claude review, #3434).
test('a failure the database cannot name unfinished is recorded with no reason', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 assert.equal(m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0'),UNFINISHED_REFUSED:'1'}}).status,1);
 assert.deepEqual(m.outcomes(),['install unconfirmed '],'written again with no reason');
});

test('Update now finishes an update that did not finish, at once', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 assert.equal(m.gtmworks(['updater'],{extra:{ENGINE_FAIL_REF:ref('v1.10.0')}}).status,1);
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/Automatic updates: off\.\nAn update did not finish: Update now finishes it, or run gtmworks install\./);
 m.setRow('button=t auto=f state=requested used=0');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
});

// #3098: Update now's progress window reads the stage the update is in from the row, written only for the update the
// install owner asked for and only while it runs; an automatic one keeps its stages in its own file. A failure says
// where it stopped and whether the previous version was kept, put back or cannot be confirmed, never more than the
// update did.
test('Update now writes its stages on the row while it runs, and a failure says where it stopped and how the previous version was left', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.stages(),['download   ','backup   ','install   '],'each stage, in order, with no count it does not know');
 assert.deepEqual(m.updates(),['read ','updating ','updated v1.10.0']);
 // The download fails: nothing was switched, and the previous version keeps serving.
 const failing=machine(t);
 ok(failing.line(['--version','v1.2.3']));
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater'],{extra:{PULL_FAILS:'1'}}).status,1);
 assert.deepEqual(failing.stages(),['download   ']);
 assert.deepEqual(failing.outcomes(),['download kept ']);
 // Too little space for the backup: kept, and the reason says so.
 mkdirSync(join(failing.dir,'backups'),{recursive:true});
 writeFileSync(join(failing.dir,'backups/gtmworks-20261212T090000Z-1.tgz'),Buffer.alloc(1048576));
 writeFileSync(join(failing.root,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 0 100%% /\\n"\n',{mode:0o755});
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater']).status,1);
 assert.deepEqual(failing.stages(),['download   ','backup   ']);
 assert.deepEqual(failing.outcomes(),['backup kept space']);
 rmSync(join(failing.root,'bin/df'));
 // A backup that stopped the install and could not start all of it again: nothing was switched, but that the previous
 // version runs cannot be confirmed.
 failing.setRow('button=t auto=f state=requested used=');
 failing.clear(); failing.clearUpdates();
 assert.equal(failing.gtmworks(['updater'],{extra:{BACKUP_LEFT_STOPPED:'1'}}).status,1);
 assert.deepEqual(failing.outcomes(),['backup unconfirmed ']);
 // The new version fails after its migrations ran, and the update took no backup to put back (Update now always takes
 // one; here the archive it names is gone): the window is told the previous version cannot be confirmed.
 const lost=machine(t);
 ok(lost.line(['--version','v1.2.3']));
 lost.setRow('button=t auto=f state=requested used=');
 lost.clear(); lost.clearUpdates();
 assert.equal(lost.gtmworks(['updater'],{extra:{FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1',AT_BACKUP:'true',RESTORE_FAILS:'1'}}).status,1);
 assert.deepEqual(lost.outcomes(),['install unconfirmed ']);
 // The new release's installer stopped before it switched anything, and putting the previous release's files back
 // stopped the same way: the record still names v1.2.3, but nothing proves the update put it back, so the window is not
 // told it was restored (#3098: never a rollback claimed without evidence).
 const stuck=machine(t);
 ok(stuck.line(['--version','v1.2.3']));
 stuck.setRow('button=t auto=f state=requested used=');
 stuck.clear(); stuck.clearUpdates();
 const unfinished=stuck.gtmworks(['updater'],{extra:{PULL_FAIL_REFS:`${ref('v1.10.0')} ${ref('v1.2.3')}`}});
 assert.equal(unfinished.status,1);
 assert.match(readFileSync(join(stuck.dir,'.gtmworks-updater.log'),'utf8'),/Putting the previous release's files back did not finish/);
 assert.equal(readFileSync(join(stuck.dir,'.install-release'),'utf8').trim(),ref('v1.2.3'));
 assert.deepEqual(stuck.outcomes(),['install unconfirmed ']);
 // An automatic update writes no stage on the row: no window follows it.
 const auto=machine(t);
 ok(auto.line(['--version','v1.2.3']));
 auto.setRow('button=t auto=t state=idle used=7200');
 auto.idle();
 auto.clear(); auto.clearUpdates();
 ok(auto.gtmworks(['updater']));
 assert.deepEqual(auto.updates(),['read ','read ','checked ','read ','read ','updated v1.10.0']);
 assert.deepEqual(auto.stages(),[]);
 // A person's own gtmworks update writes no stage at all.
 const own=machine(t);
 ok(own.line(['--version','v1.2.3']));
 own.clear();
 ok(own.gtmworks(['update']));
 assert.equal(existsSync(join(own.dir,'.gtmworks-update-progress')),false);
});

test('gtmworks update-button and auto-update write the switch, gtmworks status shows them, and an old database refuses', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const off=m.gtmworks(['update-button','off']);
 ok(off);
 assert.match(off.stdout,/^Update now is off: Administrators see no button/m);
 const on=m.gtmworks(['auto-update','on']);
 ok(on);
 assert.match(on.stdout,/^Automatic updates are on:/m);
 assert.match(on.stdout,/once an hour has passed with no one using gtmworks and no Agent working; while it stays quiet, each newer version goes in the minute it is out\. An update that finds no quiet hour for 24 hours runs at 04:00, once no Agent is working\. On the main channel a working Agent holds only its own Company's Agents, which take the version by themselves once they have finished\.$/m);
 assert.equal(m.row(),'button=f auto=t state=idle used=');
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: off\. Automatic updates: on\.$/m);
 ok(m.gtmworks(['update-button','on'])); ok(m.gtmworks(['auto-update','off']));
 assert.match(m.gtmworks(['status']).stdout,/^Update now button: on\. Automatic updates: off\.$/m);
 const old=m.gtmworks(['auto-update','on'],{extra:{UPDATES_MISSING:'1'}});
 assert.equal(old.status,1);
 assert.match(old.stderr,/comes from before Update now \(gtmworks update brings it\)\. Nothing was changed\./);
 for(const args of [['update-button'],['update-button','maybe'],['auto-update','on','extra'],['updater','now'],['auto-update','on','--version','v1.2.3']]) {
  assert.equal(m.gtmworks(args).status,2,args.join(' '));
 }
});

test('the web app\'s container has no Docker socket and no host access: the updater outside it is the only way to update', () => {
 const compose=load(readFileSync('docker-compose.install.yml','utf8'));
 for(const name of ['web','worker']) {
  const service=compose.services[name];
  assert.ok(service,name);
  // No mount at all: no Docker socket, no host folder, no volume.
  assert.equal(service.volumes,undefined,`${name} mounts nothing`);
  for(const key of ['privileged','cap_add','devices','pid','ipc','network_mode','userns_mode','security_opt','group_add']) {
   assert.equal(service[key],undefined,`${name} has no ${key}`);
  }
  assert.doesNotMatch(JSON.stringify(service),/docker\.sock|DOCKER_HOST/,`${name} names no Docker daemon`);
 }
 // No service of the install, nor any Engine, mounts the Docker socket.
 for(const file of ['docker-compose.install.yml','scripts/engine-template.yml']) {
  assert.doesNotMatch(readFileSync(file,'utf8'),/docker\.sock/,file);
 }
});

// #3503: on the designated automatic main install, the host updater asks the published pair's eligibility decision
// before an automatic update, holds an unsafe decision with its reason and without a failure pause, re-evaluates on the
// next run, and revalidates the proof under the update lock. Unknown hosts keep their existing updater path.
const designatedMachine = t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 const state=join(m.home,'.local/state/gtmworks');
 mkdirSync(state,{recursive:true});
 let machineId='test-host';
 try { machineId=readFileSync('/etc/machine-id','utf8').trim(); } catch { /* a machine without one */ }
 writeFileSync(join(state,'designated-main'),`schema=1\ninstall=${realpathSync(m.dir)}\nhost=${machineId}\n`);
 const files=join(m.root,'eligibility');
 mkdirSync(files,{recursive:true});
 for(const name of ['current','current-addon','target','target-addon']) writeFileSync(join(files,`${name}.json`),'{"schema":1}\n');
 return {m,files,decision:join(files,'decision.json'),revalidate:join(files,'revalidate.json')};
};
const decisionJson = (eligible, code, reason) => `${JSON.stringify({schema:1,decision:eligible?'eligible':'hold',eligible,code,reason,proof:eligible?'sha256:'+'a'.repeat(64):'',targetRef:`ghcr.io/${repo}:main@sha256:${'9'.repeat(64)}`},null,2)}\n`;
const revalidateJson = (ok, code, reason) => `${JSON.stringify({ok,code,reason},null,2)}\n`;

test('the designated automatic main install holds an unsafe decision with its reason and re-evaluates to update when it becomes eligible', t => {
 const {m,files,decision,revalidate}=designatedMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 const extra={
  MAIN_HEX:newer,
  CURRENT_RELEASE:mainRef,
  TARGET_REF:`ghcr.io/${repo}:main@sha256:${newer}`,
  CURRENT_APP_ID:`sha256:${mainHex}`,
  TARGET_APP_ID:`sha256:${newer}`,
  CURRENT_ADDON_ID:`sha256:${mainAddonHex}`,
  TARGET_ADDON_ID:`sha256:${mainAddonHex}`,
  CURRENT_ARTIFACT_FILE:join(files,'current.json'),
  CURRENT_ADDON_ARTIFACT_FILE:join(files,'current-addon.json'),
  TARGET_ARTIFACT_FILE:join(files,'target.json'),
  TARGET_ADDON_ARTIFACT_FILE:join(files,'target-addon.json'),
  DECISION_FILE:decision,
  REVALIDATE_FILE:revalidate,
  DECISION_INPUT_LOG:join(files,'decision-input.log'),
  REVALIDATE_INPUT_LOG:join(files,'revalidate-input.log'),
 };
 writeFileSync(decision,decisionJson(false,'worker-changed','the worker changed between the running and target pair'));
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 m.freeze();
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const held=m.gtmworks(['updater'],{extra});
 ok(held,held.stdout+held.stderr);
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'a held decision switches nothing');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update is held: the worker changed between the running and target pair \(worker-changed\)\.$/m);
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')),'a held update stays due');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a held decision is not a failure pause');
 assert.equal(JSON.parse(readFileSync(join(m.dir,'.gtmworks-eligibility.json'),'utf8')).code,'worker-changed');
 // Evidence returns: the next run decides eligible and updates, passing the proof through revalidation under the lock.
 writeFileSync(decision,decisionJson(true,'eligible','the published pair is a proven presentation-only delta with compatible rollback'));
 m.clear(); m.clearUpdates();
 const updated=m.gtmworks(['updater'],{extra});
 ok(updated,updated.stdout+updated.stderr+m.file('.gtmworks-updater.log'));
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[`${newer} update`]);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
 assert.equal(JSON.parse(readFileSync(join(m.dir,'.gtmworks-eligibility.json'),'utf8')).eligible,true);
 assert.match(readFileSync(join(files,'revalidate-input.log'),'utf8'),/"proofId":"sha256:a{64}"/);
 assert.match(readFileSync(join(files,'decision-input.log'),'utf8'),/"designation":\{"markerText":"schema=1/);
});

test('the designated automatic main install holds even at the aged 04:00 fallback, and a failed revalidation waits without a pause', t => {
 const {m,files,decision,revalidate}=designatedMachine(t);
 const newer=hex('9');
 const extra={
  MAIN_HEX:newer,
  CURRENT_RELEASE:mainRef,
  TARGET_REF:`ghcr.io/${repo}:main@sha256:${newer}`,
  CURRENT_APP_ID:`sha256:${mainHex}`,
  TARGET_APP_ID:`sha256:${newer}`,
  CURRENT_ADDON_ID:`sha256:${mainAddonHex}`,
  TARGET_ADDON_ID:`sha256:${mainAddonHex}`,
  CURRENT_ARTIFACT_FILE:join(files,'current.json'),
  CURRENT_ADDON_ARTIFACT_FILE:join(files,'current-addon.json'),
  TARGET_ARTIFACT_FILE:join(files,'target.json'),
  TARGET_ADDON_ARTIFACT_FILE:join(files,'target-addon.json'),
  DECISION_FILE:decision,
  REVALIDATE_FILE:revalidate,
 };
 const hour=m.hour();
 writeFileSync(decision,decisionJson(false,'worker-changed','the worker changed between the running and target pair'));
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 m.freeze();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-25*3600}\n`);
 m.setRow('button=t auto=t state=idle used=900');
 m.idle();
 m.clear(); m.clearUpdates();
 const fallback=m.gtmworks(['updater'],{extra:{...extra,GTMWORKS_UPDATE_FALLBACK_HOUR:hour}});
 ok(fallback,fallback.stdout+fallback.stderr);
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'the aged fallback does not bypass an unsafe decision');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update is held: the worker changed between the running and target pair \(worker-changed\)\.$/m);
 // Eligible decision but a stale proof at revalidation: nothing is switched, no failure pause, stays due.
 writeFileSync(decision,decisionJson(true,'eligible','the published pair is a proven presentation-only delta with compatible rollback'));
 writeFileSync(revalidate,revalidateJson(false,'stale-callback','the proof does not belong to this updater callback'));
 m.setRow('button=t auto=t state=idle used=7200');
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const waited=m.gtmworks(['updater'],{extra});
 ok(waited,waited.stdout+waited.stderr);
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'a stale proof switches nothing');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a revalidation hold is not a failure pause');
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')),'the update stays due after a revalidation hold');
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: the proof does not belong to this updater callback\. Nothing was switched/);
 // A proof that goes stale while the backup is taken waits with that backup, and the next try uses it (#4451).
 const eligible=revalidateJson(true,'ok','the proof still matches the running pair and target artifacts');
 const stale=join(files,'stale.json');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 writeFileSync(stale,revalidateJson(false,'stale-callback','the proof does not belong to this updater callback'));
 writeFileSync(revalidate,eligible);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{...extra,AT_BACKUP:`cp '${stale}' '${revalidate}'`}}));
 assert.deepEqual(m.steps(),['backup']);
 writeFileSync(revalidate,eligible);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(m.steps(),['update'],'no second backup');
});

// #3504: the held private warm-up and atomic rollback on the designated automatic main install. Activation is held
// by the private warm-switch marker (no command writes it); every fixture below is bounded and uses the fake Docker
// and real local helper code, with the outcome judged by the route, the journal, the installation and the row.
const activateWarm = m => {
 const state=join(m.home,'.local/state/gtmworks');
 mkdirSync(state,{recursive:true});
 let machineId='test-host';
 try { machineId=readFileSync('/etc/machine-id','utf8').trim(); } catch { /* a machine without one */ }
 writeFileSync(join(state,'warm-switch'),`schema=1\ninstall=${realpathSync(m.dir)}\nhost=${machineId}\n`);
};
const warmMachine = t => {
 const d=designatedMachine(t);
 activateWarm(d.m);
 mkdirSync(join(d.m.dir,'scripts'),{recursive:true});
 writeFileSync(join(d.m.dir,'scripts/install-nginx.conf'),readFileSync('scripts/install-nginx.conf','utf8'));
 return d;
};
const warmExtra = (files, decision, revalidate, newer) => ({
 MAIN_HEX:newer,
 CURRENT_RELEASE:mainRef,
 TARGET_REF:`ghcr.io/${repo}:main@sha256:${newer}`,
 CURRENT_APP_ID:`sha256:${mainHex}`,
 TARGET_APP_ID:`sha256:${newer}`,
 CURRENT_ADDON_ID:`sha256:${mainAddonHex}`,
 TARGET_ADDON_ID:`sha256:${mainAddonHex}`,
 CURRENT_ARTIFACT_FILE:join(files,'current.json'),
 CURRENT_ADDON_ARTIFACT_FILE:join(files,'current-addon.json'),
 TARGET_ARTIFACT_FILE:join(files,'target.json'),
 TARGET_ADDON_ARTIFACT_FILE:join(files,'target-addon.json'),
 DECISION_FILE:decision,
 REVALIDATE_FILE:revalidate,
 GTMWORKS_WARM_PROBE_WAIT:'0',
 GTMWORKS_WARM_VERIFY_WAIT:'0',
 GTMWORKS_WARM_MEM_MB:'2048',
 GTMWORKS_WARM_DISK_MB:'4096',
});
const dueAuto = (m, extra={}) => {
 m.freeze();
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 return extra;
};
const eligibleDecision = decision => writeFileSync(decision,decisionJson(true,'eligible','the published pair is a proven presentation-only delta with compatible rollback'));

test('the designated warm-up privately prepares the exact candidate, probes it as a Member, validates the route, commits the pair and blocks a third version (#3504)', t => {
 const {m,files,decision,revalidate}=warmMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 eligibleDecision(decision);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 const beforeRoute=m.file('scripts/install-nginx.conf');
 const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
 const run=m.gtmworks(['updater'],{extra});
 ok(run, run.stdout+run.stderr+m.file('.gtmworks-updater.log'));
 // Only the backup's installer ran; the running owner, worker, gateway and Engines were never recreated.
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'the installer never replaced the serving pair');
 assert.ok(m.installer().includes(`${mainHex} backup ${join(m.dir,'backups')}`),'the backup preserves its protection: '+JSON.stringify(m.installer()));
 // The candidate started privately with the page role and no published port, probed before any route changed.
 const docker=m.docker();
 assert.match(docker,/run -d --name gtmworks-install-warm /);
 assert.match(docker,/run -d --name gtmworks-install-warm /);
 assert.match(docker,/run -d --name gtmworks-install-warm [^\n]*--env-file [^\n]*candidate\.env/);
 assert.match(m.file('.gtmworks-warm/candidate.env'),/^GTMWORKS_WEB_ROLE=page$/m);
 assert.doesNotMatch(docker,/run -d[^\n]*gtmworks-install-warm[^\n]*-p /);
 assert.match(docker,/exec gtmworks-install-warm node \/app\/scripts\/update-warmup-probe\.mjs http:\/\/127\.0\.0\.1:3000 gcandidate3504/);
 assert.match(docker,/exec gtmworks-install-warm node \/app\/scripts\/update-warmup-probe\.mjs http:\/\/gateway:8080 gcandidate3504/);
 assert.match(docker,/compose --env-file \.env\.install -f docker-compose\.install\.yml exec -T gateway nginx -s reload/);
 assert.match(docker,/\/app\/scripts\/update-warmup\.mjs route \/base\.conf/);
 assert.match(docker,/\/app\/scripts\/update-warmup\.mjs validate \/base\.conf \/pair\.conf/);
 // The committed route names both builds and keeps every stateful route on the owner.
 const pair=m.file('scripts/install-nginx.conf');
 assert.notEqual(pair,beforeRoute);
 assert.match(pair,/upstream pair_page \{ server gtmworks-install-warm:3000 max_fails=1 fail_timeout=10s; server web:3000 backup; \}/);
 assert.match(pair,/"gowner3504" web:3000;/);
 assert.match(pair,/"gcandidate3504" gtmworks-install-warm:3000;/);
 assert.match(pair,/location \/api\/ \{ set \$web web:3000; proxy_pass http:\/\/\$web; \}/);
 assert.match(pair,/proxy_buffering off;/);
 // The target files and record are committed only after verification; the journal is active; the backup is kept.
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.match(m.file('.gtmworks-pair'),/^last_good_digest=sha256:[0-9a-f]{64}$/m);
 assert.match(m.file('.gtmworks-pair'),/^pair_digest=sha256:[0-9a-f]{64}$/m);
 assert.equal(m.file('.gtmworks-warm/last-good.conf'),beforeRoute);
 assert.ok(existsSync(join(m.dir,'backups/gtmworks-test.tgz')));
 assert.match(m.updates().join('\n'),/updated main@/);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
 // A third version is held (and stays due, no failure pause) while the pair is active.
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const blocked=m.gtmworks(['updater'],{extra:{...extra,PROBE_HEX:hex('8')}});
 ok(blocked, blocked.stdout+blocked.stderr+m.file('.gtmworks-updater.log'));
 assert.deepEqual(m.installer().filter(line=>/ update$/.test(line)),[],'no third version is warmed');
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: a verified warm-up pair is still active/);
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
});

test('a warm-up whose candidate fails its private probes or exposes a port leaves verified A serving and pauses one failure (#3504)', t => {
 for(const [label,extraFault] of [['failed probe',{WARM_PROBE_FAIL:'1'}],['public port',{WARM_PUBLIC_PORT:'1'}],['audit change',{WARM_CHANGE_FINGERPRINT:'1'}]]) {
  const {m,files,decision,revalidate}=warmMachine(t);
  const newer=hex('9');
  writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
  eligibleDecision(decision);
  writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
  const beforeRoute=m.file('scripts/install-nginx.conf');
  const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
  const marker=join(m.root,'fingerprint-changed');
  const run=m.gtmworks(['updater'],{extra:{...extra,...extraFault,...(label==='audit change'?{WARM_FINGERPRINT_MARKER:marker}:{})}});
  assert.notEqual(run.status,0,label);
  assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute,`${label}: the serving route is untouched`);
  assert.equal(m.file('.install-release'),`${mainRef}\n`,`${label}: the last-good release record is kept`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pair')),false,`${label}: the abandoned candidate journal is cleared: ${m.file('.gtmworks-pair')} | ${m.file('.gtmworks-updater.log')}`);
  assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false,`${label}: the candidate container is removed`);
  assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],`${label}: nothing was installed`);
  assert.ok(existsSync(join(m.dir,'.gtmworks-auto-failed')),`${label}: the failure pause is recorded`);
  assert.doesNotMatch(m.installer().join('\n'),/ restore /,`${label}: no backup was restored over newer data`);
  assert.match(m.file('.gtmworks-updater.log'),/The warm-up failed \(/);
 }
});

test('a delayed Add-on and unavailable resources hold safely, then the warm-up makes progress when the delay clears or resources return (#3504)', t => {
 const {m,files,decision,revalidate}=warmMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 eligibleDecision(decision);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
 // Unavailable memory holds before a candidate starts, keeping the update due without a failure pause.
 const low=m.gtmworks(['updater'],{extra:{...extra,GTMWORKS_WARM_MEM_MB:'10'}});
 ok(low, low.stdout+low.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: available memory 10 MB is below the 512 MB needed/);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')));
 // A delayed Add-on (probe fails once, then answers) progresses after one wait.
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 const delayFile=join(m.root,'delay-once');
 writeFileSync(delayFile,'1');
 m.clear(); m.clearUpdates();
 const delayed=m.gtmworks(['updater'],{extra:{...extra,WARM_PROBE_FAIL_FILE:delayFile,GTMWORKS_WARM_PROBE_WAIT:'2'}});
 ok(delayed, delayed.stdout+delayed.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
});

test('a failed post-reload verification routes back automatically, keeps a candidate for retained clients, and lets safe progress resume when they leave (#3504)', t => {
 const {m,files,decision,revalidate}=warmMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 eligibleDecision(decision);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 const beforeRoute=m.file('scripts/install-nginx.conf');
 const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
 const retainedMarker=join(m.root,'retained-after-fail');
 const failed=m.gtmworks(['updater'],{extra:{...extra,WARM_ROUTED_FAIL:'1',WARM_RETAINED_CLIENTS:'2',WARM_RETAINED_AFTER:retainedMarker,WARM_ROUTED_FAIL_MARKER:retainedMarker}});
 assert.notEqual(failed.status,0);
 // The route was replaced and reloaded, failed verification, was restored and reloaded again; the last-good files
 // and record are back; the candidate is kept only while two retained clients hold it; no backup was restored.
 const reloads=(m.docker().match(/exec -T gateway nginx -s reload/g)??[]).length;
 assert.equal(reloads,2,`reloads: ${m.docker()}\n${m.file('.gtmworks-updater.log')}`);
 assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),true);
 assert.match(m.file('.gtmworks-pair'),/^phase=rolled-back$/m);
 assert.match(m.file('.gtmworks-pair'),/^retained=yes$/m);
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-failed')));
 assert.doesNotMatch(m.installer().join('\n'),/ restore /);
 // While the retained clients remain, a third version is held without another candidate.
 rmSync(join(m.dir,'.gtmworks-auto-failed'),{force:true});
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const held=m.gtmworks(['updater'],{extra:{...extra,PROBE_HEX:hex('8'),WARM_RETAINED_CLIENTS:'2',WARM_RETAINED_AFTER:retainedMarker}});
 ok(held, held.stdout+held.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: the rolled-back candidate still has retained clients/);
 assert.equal(m.docker().includes('run -d --name gtmworks-install-warm'),false);
 // The clients leave: the next run retires the rolled-back candidate and the pair can make progress again.
 rmSync(m.env.WARM_CANDIDATE_FILE,{force:true});
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 m.setRow('button=t auto=t state=idle used=7200');
 m.clear(); m.clearUpdates();
 const resumed=m.gtmworks(['updater'],{extra:{...extra,WARM_RETAINED_CLIENTS:'0'}});
 ok(resumed, resumed.stdout+resumed.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
});

test('a crash around the commit or an unfinished update is recovered deterministically under the update lock before anything is promoted (#3504)', t => {
 // A crash while committing restores the last-good route and files; retained clients keep the candidate, and the
 // next run retires it once none remain.
 const d=warmMachine(t);
 const m=d.m;
 const beforeRoute=m.file('scripts/install-nginx.conf');
 const newer=hex('9');
 mkdirSync(join(m.dir,'.gtmworks-warm'),{recursive:true});
 writeFileSync(join(m.dir,'.gtmworks-warm/last-good.conf'),beforeRoute);
 writeFileSync(join(m.dir,'.gtmworks-warm/pair.conf'),beforeRoute.replace('location / { set $web web:3000; proxy_pass http://$web; }','location / { return 421; }'));
 writeFileSync(join(m.dir,'scripts/install-nginx.conf'),m.file('.gtmworks-warm/pair.conf'));
 writeFileSync(m.env.WARM_CANDIDATE_FILE,'candidate');
 m.setRow('button=t auto=f state=idle used=');
 m.clear(); m.clearUpdates(); m.clearUpdates();
 const state=[
  'schema=1','phase=committing','attempt=12','generation=4','target_version=main',
  `owner_release=${mainRef}`,`owner_image_id=sha256:${mainHex}`,'owner_build=gowner3504',
  `candidate_release=${mainRef.replace(mainHex,newer)}`,`candidate_image_id=sha256:${newer}`,'candidate_build=gcandidate3504',
  `pair_digest=sha256:${'5'.repeat(64)}`,`last_good_digest=sha256:${'6'.repeat(64)}`,'backup=backups/archive.tgz','retained=no',
 ].join('\n')+'\n';
 writeFileSync(join(m.dir,'.gtmworks-pair'),state);
 const recovered=m.gtmworks(['updater'],{extra:{WARM_RETAINED_CLIENTS:'2'}});
 ok(recovered, recovered.stdout+recovered.stderr);
 assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute);
 assert.match(m.docker(),/exec -T gateway nginx -s reload/);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),true);
 assert.match(m.file('.gtmworks-pair'),/^phase=rolled-back$/m);
 assert.match(m.file('.gtmworks-pair'),/^retained=yes$/m);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 // No client holds it now: the next run retires the candidate and clears the journal.
 m.clear();
 const retired=m.gtmworks(['updater'],{extra:{WARM_RETAINED_CLIENTS:'0'}});
 ok(retired, retired.stdout+retired.stderr);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false);
 assert.equal(existsSync(join(m.dir,'.gtmworks-pair')),false);
 // A committed active pair whose route still matches and whose candidate runs stays committed.
 const active=warmMachine(t);
 const am=active.m;
 const target=mainRef.replace(mainHex,newer);
 mkdirSync(join(am.dir,'.gtmworks-warm'),{recursive:true});
 writeFileSync(join(am.dir,'.gtmworks-warm/target-install.sh'),`#!/bin/sh\n# target ${newer}\n`);
 writeFileSync(join(am.dir,'.gtmworks-warm/target-compose.yml'),`services:\n  web:\n    image: ${target}\n`);
 writeFileSync(join(am.dir,'.gtmworks-warm/target-gtmworks.sh'),'#!/bin/sh\n');
 writeFileSync(join(am.dir,'.gtmworks-warm/last-good.conf'),beforeRoute);
 writeFileSync(join(am.dir,'scripts/install-nginx.conf'),beforeRoute.replace('location / { set $web web:3000; proxy_pass http://$web; }','location / { return 421; }'));
 writeFileSync(am.env.WARM_CANDIDATE_FILE,'candidate');
 const digest=`sha256:${createHash('sha256').update(am.file('scripts/install-nginx.conf')).digest('hex')}`;
 writeFileSync(join(am.dir,'.gtmworks-pair'),[
  'schema=1','phase=active','attempt=12','generation=4','target_version=main',
  `owner_release=${mainRef}`,`owner_image_id=sha256:${mainHex}`,'owner_build=gowner3504',
  `candidate_release=${target}`,`candidate_image_id=sha256:${newer}`,'candidate_build=gcandidate3504',
  `pair_digest=${digest}`, `last_good_digest=sha256:${'6'.repeat(64)}`,'backup=backups/archive.tgz','retained=no',
 ].join('\n')+'\n');
 am.setRow('button=t auto=f state=idle used=');
 am.clear(); am.clearUpdates();
 const kept=am.gtmworks(['updater'],{extra:{WARM_RETAINED_CLIENTS:'1'}});
 ok(kept, kept.stdout+kept.stderr);
 assert.match(am.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(am.file('.install-release'),`${target}\n`);
 assert.equal(existsSync(am.env.WARM_CANDIDATE_FILE),true);
});

test('a route that fails validation, gateway check or reload leaves no partial route and restores verified last-good before the next promotion (#3504)', t => {
 for(const [label,fault] of [
  ['nginx validation',{WARM_NGINX_TEST_EXIT:'1'}],
  ['gateway check',{WARM_GATEWAY_TEST_EXIT:'1'}],
  ['failed reload',{WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE:null}],
 ]) {
  const {m,files,decision,revalidate}=warmMachine(t);
  const newer=hex('9');
  writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
  eligibleDecision(decision);
  writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
  const beforeRoute=m.file('scripts/install-nginx.conf');
  const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
  if(label==='failed reload') { fault.WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE=join(m.root,'reload-fails-once'); writeFileSync(fault.WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE,'1'); }
  const run=m.gtmworks(['updater'],{extra:{...extra,...fault}});
  assert.notEqual(run.status,0,label);
  assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute,`${label}: no latent partial route remains`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pair')),false,`${label}: the unfinished journal is closed`);
  assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false,`${label}: the candidate is removed`);
  assert.equal(m.file('.install-release'),`${mainRef}\n`,`${label}: the last-good release record is kept`);
  assert.ok(existsSync(join(m.dir,'.gtmworks-auto-failed')),`${label}: the failure pause is kept`);
  const reloads=(m.docker().match(/exec -T gateway nginx -s reload/g)??[]).length;
  assert.equal(reloads,label==='nginx validation'?0:label==='gateway check'?1:2,`${label}: reloads ${reloads}`);
 }
});

// #4493 (ADR 0057): an automatic update that leaves the Agents alone copies the database alone, and only one of an install
// on the main channel. The newer build migrates, as such an update may.
const migratingMain=hex('8');
function onMain(t) {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 writeFileSync(join(m.env.FIXTURE,'migrations',migratingMain),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 m.freeze(Date.UTC(2026,11,23,12)/1000);
 const quiet=()=>{ m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear(); m.clearUpdates(); };
 quiet();
 const run=(extra={},args=['updater'])=>m.gtmworks(args,{extra:{MAIN_HEX:migratingMain,AGENTS_FOLLOW:'yes',TZ:'UTC',...extra}});
 const copies=()=>readdirSync(join(m.dir,'backups')).filter(name=>name.startsWith('database-'));
 return {m,quiet,run,copies};
}
const mainBefore=`main@sha256:${mainHex}`;

test('an automatic update moves the pages alone: it copies only the database, reads the copy back, then installs', t => {
 const {m,run,copies}=onMain(t);
 writeFileSync(`${m.env.DB_FILE}.written`,'a message\n');
 ok(run());
 assert.deepEqual(m.steps(),['update'],'no full backup');
 assert.ok(m.installer().includes('pages alone'),'no Engine and no work sandbox is the installer\'s to touch');
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,migratingMain)}\n`);
 const [name,...more]=copies();
 assert.deepEqual(more,[]);
 assert.match(name,/^database-20261223T120000Z-\d+\.dump$/);
 const copy=join(m.dir,'backups',name);
 assert.equal(readFileSync(copy,'utf8'),'PGDMP\n001.sql\n002.sql\n003.sql\n004.sql\nthe database\na message\n','the database from before the migration');
 assert.equal(statSync(copy).mode&0o777,0o600,'the install owner\'s alone');
 // Written, read back whole, and only then the update's installer.
 const steps=m.docker().split('\n');
 const [dumped,read]=['pg_dump','pg_restore -f /dev/null'].map(what=>steps.findIndex(step=>step.includes(what)));
 assert.ok(dumped>0&&read>dumped);
 const log=m.file('.gtmworks-updater.log');
 assert.match(log,new RegExp(`^Database copy: ${copy}$`,'m'));
 assert.doesNotMatch(log,/^Backup: /m,'never named a full backup');
 assert.equal(log.trim().split('\n').at(-1),`To go back to ${mainBefore}, with the database of the copy taken at 2026-12-23 12:00 UTC: gtmworks restore '${copy}' --version ${mainBefore}`);
 // gtmworks status counts it apart from the full backups.
 const status=m.gtmworks(['status'],{extra:{TZ:'UTC'}});
 assert.match(status.stdout,/^Backups: 0 archives, /m);
 assert.match(status.stdout,new RegExp(`^Copies of the database alone: 1, the newest ${name}\\.$`,'m'));
});

test('an update that cannot copy the database, or read the copy back, updates nothing', t => {
 for(const [extra,why] of [[{DUMP_FAILS:'1'},/connection to server failed/],[{COPY_UNREADABLE:'1'},/could not read from input file/],[{DB_SIZE:'999999999999999999'},/^Not enough free space in /m]]) {
  const {m,run,copies}=onMain(t);
  mkdirSync(join(m.dir,'backups'),{recursive:true});
  const failed=run(extra);
  assert.equal(failed.status,1,failed.stdout);
  assert.deepEqual(m.steps(),[],'nothing was backed up, installed or migrated');
  assert.equal(m.file('.install-release'),`${mainRef}\n`);
  assert.match(m.file('.gtmworks-updater.log'),why);
  assert.deepEqual(readdirSync(join(m.dir,'backups')),[],'no copy that cannot be used is left');
  assert.deepEqual(m.outcomes(),[`backup kept ${extra.DB_SIZE?'space':''}`]);
 }
});

test('any other update takes the full backup: Agents changed, unknown, Update now, by hand, and an install on tagged releases', t => {
 const full=(setup,extra,args,why)=>{
  ok(setup.run(extra,args),why);
  assert.deepEqual(setup.m.steps(),['backup','update'],why);
  assert.ok(!setup.m.docker().includes('pg_dump'),why);
 };
 const changed=onMain(t);
 full(changed,{AGENTS_FOLLOW:''},undefined,'the Agents cannot take it later');
 assert.ok(!changed.m.installer().includes('pages alone'));
 assert.match(changed.m.file('.gtmworks-updater.log'),/^This update takes the full backup: it pins another Engine than gtmworks-engine-first runs\.$/m);
 // A release from before #4492 cannot say, so it is unknown.
 const older=onMain(t);
 const template=join(older.m.env.FIXTURE,'template-install.sh');
 writeFileSync(template,readFileSync(template,'utf8').replaceAll('agents-follow','says-nothing'));
 full(older,{},undefined,'a release that cannot say');
 const asked=onMain(t);
 asked.m.setRow('button=t auto=t state=requested used=0');
 full(asked,{},undefined,'Update now');
 full(onMain(t),{},['update'],'a person\'s own update');
 // An install that follows tagged releases updates as it did.
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear();
 full({m,run:extra=>m.gtmworks(['updater'],{extra:{AGENTS_FOLLOW:'yes',...extra}})},{},undefined,'tagged releases');
});

test('an update held after it copied the database keeps no copy, and Agents that changed meanwhile hold it before a migration', t => {
 const {m,quiet,run,copies}=onMain(t);
 const held=run({AT_DUMP:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`});
 ok(held);
 assert.match(held.stdout,/^The automatic update waits: someone used gtmworks 0 minutes ago, after it was decided\./m);
 assert.deepEqual([m.steps(),copies()],[[],[]]);
 // The installer asks again right before it migrates: it stops as a wait, and the release from before runs on.
 quiet();
 const changed=run({AGENTS_CHANGED:'yes'});
 ok(changed);
 assert.match(changed.stdout,/^The automatic update waits: only the database was copied, and it starts the Engine again\. Nothing was migrated: the next try takes the full backup\.$/m);
 assert.deepEqual([m.steps(),copies()],[['update','update'],[]],'the new release stopped, and the files of the one before went back');
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a wait is not a failure');
 assert.equal(readFileSync(m.env.DB_FILE,'utf8'),'001.sql\n002.sql\n003.sql\n004.sql\n');
 // The next try takes the full backup, though the release still says a copy is enough; the one after an install asks anew.
 quiet();
 ok(run());
 assert.deepEqual(m.steps(),['backup','update']);
 assert.equal(existsSync(join(m.dir,'.gtmworks-copy-refused')),false);
});

test('copies of the database go by number, apart from the full backups, and only when an update goes ahead', t => {
 const {m,quiet,run,copies}=onMain(t);
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const archives=[1,2,3,4].map(n=>`gtmworks-2026122${n-1}T030000Z-1.tgz`), old=[1,2,3,4].map(n=>`database-2026122${n-1}T040000Z-1.dump`), own='database-mine.dump';
 for(const name of [...archives,...old,own]) writeFileSync(join(backups,name),'');
 ok(run({AT_DUMP:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`}));
 assert.deepEqual(readdirSync(backups).sort(),[...archives,...old,own].sort(),'an update that waits removes none');
 quiet();
 ok(run());
 assert.deepEqual(copies().filter(name=>name!==own).length,3);
 assert.deepEqual(readdirSync(backups).filter(name=>!copies().includes(name)),archives,'no full backup goes for a copy');
 assert.ok([own,...old.slice(2)].every(name=>existsSync(join(backups,name))));
});

test('an update that copied only the database and never comes up is put back with that copy', t => {
 const {m,run,copies}=onMain(t);
 const failed=run({FAIL_REF:mainRef.replace(mainHex,migratingMain),FAIL_AFTER_MIGRATE:'1'});
 assert.equal(failed.status,1);
 assert.deepEqual(m.outcomes(),['install restored ']);
 assert.match(failed.stdout,new RegExp(`^The new version did not come up healthy: gtmworks ${mainBefore} is back, with the data from before the update\\.$`,'m'));
 assert.deepEqual(m.steps(),['update','update'],'the failed release, then the one from before on the database put back');
 assert.equal(readFileSync(m.env.DB_FILE,'utf8'),'001.sql\n002.sql\n003.sql\n004.sql\n');
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(copies().length,1);
 assert.doesNotMatch(m.docker(),/volume rm|compose .* down/,'no volume is touched');
});

// A copy put back by hand. It is loaded beside the database that serves, so one that cannot take its place changes nothing.
test('gtmworks restore puts a copy of the database back on the release that runs, after a copy of the current one', t => {
 const {m,copies}=onMain(t);
 const copy=join(m.dir,'backups/database-20261222T040000Z-7.dump');
 mkdirSync(join(m.dir,'backups'),{recursive:true});
 writeFileSync(copy,'PGDMP\n001.sql\n002.sql\nthe database\n');
 const unasked=m.gtmworks(['restore',copy]);
 assert.equal(unasked.status,1);
 assert.match(unasked.stderr,/This replaces the database of the gtmworks install .* Run it again with --yes to go on\. Nothing was changed\./);
 m.clear();
 const done=m.gtmworks(['restore',copy,'--yes'],{extra:{TZ:'UTC'}});
 ok(done);
 assert.deepEqual(m.installer().map(line=>line.split(' ').slice(1).join(' ')),['same-engines gtmworks_restored','update']);
 assert.equal(copies().length,2,'the database from before is in a copy of its own');
 assert.match(done.stdout,/^gtmworks is running with the database of .*database-20261222T040000Z-7\.dump\. The database from before is in .*database-20261223T120000Z-\d+\.dump\.$/m);
 const steps=m.docker().split('\n');
 const at=what=>{ const index=steps.findIndex(step=>step.includes(what)); assert.ok(index>=0,what); return index; };
 assert.ok(at('--exit-on-error -d gtmworks_restored')<at('stop id-web-running id-worker-running id-plan-board-running'),'everything serves while the copy loads');
});

test('a copy of the database that cannot take the place of the one that serves changes nothing', t => {
 for(const [extra,held,why] of [
  [{COPY_BREAKS:'1'},'001.sql',/could not be loaded whole/],
  [{},'001.sql\n999.sql',/holds migrations that the release this install runs does not carry \(999\.sql\)/],
  [{ENGINES_DIFFER:'1'},'001.sql',/does not name the same Companies' Engines this install has/],
  [{ENGINES_DIFFER:'75'},'001.sql',/Another install step holds the install lock: run this again once it finishes/],
  [{SWAP_FAILS:'1'},'001.sql',/could not take the place of the database that serves/],
 ]) {
  const {m}=onMain(t);
  const copy=join(m.root,'copy.dump');
  writeFileSync(copy,`PGDMP\n${held}\nthe database\n`);
  const before=readFileSync(m.env.DB_FILE,'utf8');
  const refused=m.gtmworks(['restore',copy,'--yes'],{extra});
  assert.equal(refused.status,1,refused.stdout);
  assert.match(refused.stderr,why);
  assert.match(refused.stderr,/Nothing was changed\.$/m);
  assert.deepEqual(m.steps(),[]);
  assert.equal(readFileSync(m.env.DB_FILE,'utf8'),before);
  if(extra.SWAP_FAILS) assert.match(m.docker(),/^start id-web-running id-worker-running id-plan-board-running$/m,'what was stopped runs again');
  else assert.doesNotMatch(m.docker(),/^stop /m);
 }
});

// The nightly backup (#4493): the updater's own run, once a night from 03:00, whether or not anything was updated.
function nightly(t,{at=Date.UTC(2026,11,23,2,59)/1000,row='button=t auto=f state=idle used='}={}) {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 rmSync(join(m.dir,'.gtmworks-nightly-backup'));
 m.setRow(row);
 m.freeze(at);
 const tick=(extra={})=>{ m.clear(); m.clearUpdates(); return m.gtmworks(['updater'],{extra:{TZ:'UTC',BACKUP_NAME:'gtmworks-20261223T030000Z-9.tgz',...extra}}); };
 return {m,tick};
}

test('a full backup is taken once a night with nobody pressing anything and automatic updates off', t => {
 const {m,tick}=nightly(t);
 ok(tick());
 assert.deepEqual(m.steps(),[],'an install that just began waits for the night');
 m.tick(60);
 ok(tick());
 assert.deepEqual(m.steps(),['backup'],'03:00');
 assert.ok(m.installer().includes('never stops'),'it asks for a backup that stops no Agent');
 assert.ok(existsSync(join(m.dir,'backups/gtmworks-20261223T030000Z-9.tgz')));
 assert.equal(statSync(join(m.dir,'.gtmworks-backup.log')).mode&0o777,0o600);
 for(const later of [60,3600,22*3600]) { m.tick(later); ok(tick()); assert.deepEqual(m.steps(),[],`once: ${later}`); }
 m.tick(3600);
 ok(tick());
 assert.deepEqual(m.steps(),['backup'],'the next night');
});

test('a nightly backup missed while the server was off is made when it is back, once', t => {
 const {m,tick}=nightly(t);
 ok(tick());
 m.freeze(Date.UTC(2026,11,25,9,30)/1000);
 ok(tick());
 assert.deepEqual(m.steps(),['backup']);
 m.tick(60);
 ok(tick());
 assert.deepEqual(m.steps(),[]);
 m.freeze(Date.UTC(2026,11,26,3)/1000);
 ok(tick());
 assert.deepEqual(m.steps(),['backup'],'and the next night as ever');
});

test('the nightly backup never runs beside an update, and Update now goes first', t => {
 const {m,tick}=nightly(t);
 ok(tick());
 m.tick(60);
 // A person's own update holds the update lock: the backup waits for the next run.
 const lock=join(m.home,'.local/state/gtmworks/update.lock');
 const during=spawnSync('/bin/sh',['-c',`flock '${lock}' '${join(m.home,'.local/bin/gtmworks')}' updater`],{env:{...m.env,TZ:'UTC'},encoding:'utf8'});
 ok(during);
 assert.deepEqual(m.steps(),[]);
 // While it runs, an update by hand is refused by the same lock.
 const refused=join(m.root,'refused');
 ok(tick({AT_BACKUP:`/bin/sh '${join(m.home,'.local/bin/gtmworks')}' update > '${refused}' 2>&1; true`}));
 assert.match(readFileSync(refused,'utf8'),/^Another gtmworks update, or the nightly backup, is running on this machine/m);
 assert.deepEqual(m.steps(),['backup']);
 // Update now, asked while a backup is due, is carried out first; the backup follows on the next run.
 const asked=nightly(t);
 ok(asked.tick());
 asked.m.tick(60); asked.m.setRow('button=t auto=f state=requested used=');
 ok(asked.tick());
 assert.deepEqual(asked.m.steps(),['backup','update']);
 assert.ok(!asked.m.installer().includes('never stops'),'the update\'s own backup');
 ok(asked.tick());
 assert.deepEqual(asked.m.steps(),['backup']);
 // An automatic update that is due waits for the run after the backup.
 const auto=nightly(t,{row:'button=t auto=t state=idle used=7200'});
 ok(auto.tick());
 auto.m.tick(60); auto.m.idle();
 ok(auto.tick());
 assert.deepEqual(auto.m.steps(),['backup']);
 auto.m.idle();
 ok(auto.tick());
 assert.deepEqual(auto.m.steps(),['backup','update']);
});

test('an update that did not finish is finished before the nightly backup, which follows it', t => {
 const {m,tick}=nightly(t,{row:'button=t auto=t state=idle used=7200'});
 ok(tick());
 const release=m.file('.install-release');
 rmSync(join(m.dir,'.install-release'));
 m.tick(60); m.idle();
 ok(tick());
 // gtmworks install runs the installer with no operation of its own.
 assert.deepEqual(m.installer(),[`${releases['v1.2.3'].hex} `],'the repair is not held by the backup that is due');
 assert.equal(m.file('.install-release'),release);
 ok(tick());
 assert.deepEqual(m.steps(),['backup']);
});

test('a nightly backup that fails is recorded with the last good one, and any full backup after it ends that', t => {
 const {m,tick}=nightly(t);
 ok(tick());
 m.tick(60);
 mkdirSync(join(m.dir,'backups'),{recursive:true});
 writeFileSync(join(m.dir,'backups/gtmworks-20261222T030007Z-41.tgz'),'');
 writeFileSync(join(m.dir,'backups/database-20261222T235900Z-42.dump'),'');
 const failed=tick({BACKUP_FAILS:'1'});
 ok(failed,'the updater goes on');
 assert.deepEqual(m.updates(),['read ','backup-failed 20261222T030007Z'],'a copy of the database is no full backup');
 assert.match(m.file('.gtmworks-backup.log'),/could not compress the archive/);
 assert.match(m.gtmworks(['status']).stdout,/^The last nightly backup failed: see .*\.gtmworks-backup\.log\. The last good full backup: gtmworks-20261222T030007Z-41\.tgz\.$/m);
 ok(tick());
 assert.deepEqual(m.steps(),[],'not again the same night');
 ok(m.gtmworks(['backup']));
 assert.ok(m.updates().includes('backup-good '));
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/nightly backup failed/);
 // With no good one there is no date.
 const none=nightly(t);
 ok(none.tick());
 none.m.tick(60);
 ok(none.tick({BACKUP_FAILS:'1'}));
 assert.deepEqual(none.m.updates(),['read ','backup-failed ']);
});

// #4492 (ADR 0058): an automatic update moves the pages, and each Company's Agents take the new version by themselves.
const linesOf=release=>`ENGINE_PLUGIN_REVISION=${release}\nENGINE_FILES_REVISION=1\nENGINE_TEMPLATE=.engines/.releases/${release}/scripts/engine-template-1.yml\nENGINE_SANDBOX_IMAGE=${release}\n`;
/** An install on main with two Companies whose Agents wait for the release that runs, and a full backup from an hour ago. */
function waitingAgents(t) {
 const {m,copies}=onMain(t);
 for(const company of ['busy','idle']) {
  mkdirSync(join(m.dir,`.engines/${company}`),{recursive:true});
  writeFileSync(join(m.dir,`.engines/${company}/.env`),`ENGINE_NAME=gtmworks-engine-${company}\nENGINE_KEY=key-${company}\n${linesOf('old')}`);
 }
 writeFileSync(join(m.dir,'.engines/.release'),linesOf('new'));
 mkdirSync(join(m.dir,'backups'),{recursive:true});
 const backup=join(m.dir,'backups/gtmworks-20261223T110000Z-1.tgz');
 writeFileSync(backup,'a full backup');
 const backedUp=(at=m.now()-3600)=>utimesSync(backup,at,at);
 backedUp();
 // One run of the updater with nothing newer on the channel, a person in the app a minute ago; BUSY_ONE is asked for anew.
 const tick=(extra={},row='button=t auto=t state=idle used=60')=>{
  m.setRow(row); m.clear(); m.clearUpdates();
  return m.gtmworks(['updater'],{extra:{MAIN_HEX:mainHex,TZ:'UTC',GTMWORKS_UPDATE_FALLBACK_HOUR:'4',...extra}});
 };
 const took=company=>m.file(`.engines/${company}/.env`).endsWith(linesOf('new'));
 return {m,copies,tick,took,backedUp,agents:()=>m.installer().filter(line=>/ agents /.test(line)).map(line=>line.split(' agents ')[1]),
  // What the updates window is told: the last list written on the row.
  told:()=>{ const line=m.docker().split('\n').findLast(one=>one.includes('step=agents-waiting')); return line&&JSON.parse(line.split('agents=')[1]).map(({engine,why})=>[engine.replace('gtmworks-engine-',''),why]); }};
}

test('of two Companies the idle one\'s Agents update while people work, and the busy one\'s after its Agent finished, with nobody pressing anything',t=>{
 const {m,tick,took,agents,told}=waitingAgents(t);
 const first=tick({BUSY_ONE:'gtmworks-engine-busy'});
 ok(first);
 assert.deepEqual([agents(),took('idle'),took('busy')],[['idle 0'],true,false]);
 assert.deepEqual(told(),[['busy','working']]);
 assert.deepEqual(m.steps(),[],'nothing else of the install is touched');
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/^The Agents of gtmworks-engine-busy still run the version before: an Agent is working\.$/m);
 // Still working: nothing of it is asked but whether it works.
 m.tick(60);
 ok(tick({BUSY_ONE:'gtmworks-engine-busy'}));
 assert.deepEqual([agents(),took('busy')],[[],false]);
 m.tick(60);
 ok(tick());
 assert.deepEqual([agents(),took('busy'),told()],[['busy 0'],true,[]]);
 // None waits: nothing is looked at again and nothing written.
 m.tick(60);
 ok(tick());
 assert.deepEqual([agents(),told()],[[],undefined]);
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/still run the version before/);
});

test('work that begins between the look and the restart leaves the Company for the next run, and is no failure',t=>{
 const {m,tick,took,agents,told}=waitingAgents(t);
 ok(tick({AGENTS_END:'76 The Agents of gtmworks-engine-x wait: an Agent is working.'}));
 assert.deepEqual([agents(),told()],[['busy 0','idle 0'],[['busy','working'],['idle','working']]]);
 m.tick(60);
 ok(tick());
 assert.deepEqual([took('busy'),took('idle')],[true,true]);
});

test('an Engine whose state cannot be read is not restarted, whoever finds it unreadable',t=>{
 const {m,tick,agents,told}=waitingAgents(t);
 ok(tick({BUSY_FAIL:'1'}));
 assert.deepEqual([agents(),told()],[[],[['busy','unread'],['idle','unread']]]);
 m.tick(60);
 ok(tick({AGENTS_END:'77 The Agents of gtmworks-engine-x wait: whether one works could not be read.'}));
 assert.deepEqual(told(),[['busy','unread'],['idle','unread']]);
});

test('a Company whose Engine did not start on the new version is tried again after an hour, and holds nobody else',t=>{
 const {m,tick,took,agents,told}=waitingAgents(t);
 const failed=tick({BUSY_ONE:'gtmworks-engine-busy',AGENTS_END:'1 The Agents of gtmworks-engine-idle did not start on the new version: they run the version before again.'});
 assert.match(failed.stderr,/^The Agents of gtmworks-engine-idle did not start on the new version: see .*\.gtmworks-agents\.log\.$/m);
 assert.deepEqual(told(),[['busy','working'],['idle','failed']]);
 m.tick(3540);
 ok(tick());
 assert.deepEqual([agents(),took('busy'),took('idle')],[['busy 0'],true,false],'the other Company goes; this one pauses');
 m.tick(60);
 ok(tick());
 assert.deepEqual([agents(),took('idle')],[['idle 0'],true]);
});

test('a move that the server\'s restart cuts off pauses its Company as a failed one does',t=>{
 const {m,tick,agents}=waitingAgents(t);
 // The installer and the updater die together, with nothing written after.
 // The run is in a process group of its own, named in the file, so nothing else goes with it.
 const group=join(m.root,'group');
 m.setRow('button=t auto=t state=idle used=60');
 const cut=m.spawnIn(['sh','-c',`setsid -w sh -c 'echo $$ > "$AGENTS_CUT"; exec sh "$HOME/.local/bin/gtmworks" updater'`],{extra:{MAIN_HEX:mainHex,TZ:'UTC',AGENTS_CUT:group}});
 assert.notEqual(cut.status,0);
 assert.match(m.file('.gtmworks-agents-waiting'),/^busy \d+ \d+ none failed$/m);
 m.tick(60);
 ok(tick({BUSY_ONE:'gtmworks-engine-idle'}));
 assert.deepEqual(agents(),[]);
 m.tick(3600);
 ok(tick({BUSY_ONE:'gtmworks-engine-idle'}));
 assert.deepEqual(agents(),['busy 0']);
});

test('a Company\'s Agents update only when a full backup was finished within the last 26 hours, and say so',t=>{
 const {m,tick,took,agents,told,backedUp}=waitingAgents(t);
 backedUp(m.now()-26*3600-1);
 ok(tick());
 assert.deepEqual([agents(),told()],[[],[['busy','backup'],['idle','backup']]]);
 assert.match(m.gtmworks(['status']).stdout,/^The Agents of gtmworks-engine-idle still run the version before: there is no full backup from the last 26 hours\.$/m);
 backedUp(m.now()-26*3600);
 ok(tick());
 assert.deepEqual([took('busy'),took('idle')],[true,true]);
 // A copy of the database alone, or none at all, is no full backup.
 const none=waitingAgents(t);
 rmSync(join(none.m.dir,'backups'),{recursive:true}); mkdirSync(join(none.m.dir,'backups'));
 writeFileSync(join(none.m.dir,'backups/database-20261223T110000Z-1.dump'),'PGDMP');
 ok(none.tick());
 assert.deepEqual([none.agents(),none.told()],[[],[['busy','backup'],['idle','backup']]]);
});

test('a Company that has waited 24 hours is tried at 04:00 with new work held back, once a night, and a working Agent still holds it',t=>{
 const {m,tick,agents,told,backedUp}=waitingAgents(t);
 const busy={BUSY_ONE:'gtmworks-engine-busy'}, still={...busy,AGENTS_END:'76 The Agents of gtmworks-engine-busy wait: an Agent is working.'};
 ok(tick(busy));
 const night=(hours,minutes=0)=>{ m.freeze(Date.UTC(2026,11,hours>=24?24:23,hours%24,minutes)/1000); backedUp(); };
 // 04:00 of the first night: it has waited 16 hours.
 night(24+4); ok(tick(busy)); assert.deepEqual(agents(),[]);
 // Past the 24 hours, at another hour.
 night(24+13); ok(tick(busy)); assert.deepEqual(agents(),[]);
 m.freeze(Date.UTC(2026,11,25,4)/1000); backedUp();
 ok(tick(still));
 assert.deepEqual([agents(),told()],[['busy 300'],[['busy','working']]]);
 m.tick(60); ok(tick(still)); assert.deepEqual(agents(),[],'once a night');
 m.freeze(Date.UTC(2026,11,26,4)/1000); backedUp();
 ok(tick(busy));
 assert.deepEqual([agents(),told()],[['busy 300'],[]]);
});

test('an Agent at work holds neither the pages nor their way back, and a release that needs the Agents waits for them',t=>{
 const {m,copies,tick,took}=waitingAgents(t);
 const working={BUSY_ENGINES:'Engine gtmworks-engine-busy: 1 Agent working',MAIN_HEX:migratingMain}, quiet='button=t auto=t state=idle used=7200';
 // A person in the app holds them as before.
 ok(tick({...working,AGENTS_FOLLOW:'yes'}));
 assert.deepEqual(m.steps(),[]);
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: someone used gtmworks 1 minute ago\.$/m);
 // A release the Agents cannot take later waits, and is not asked about again before it is quiet or another is out.
 const together=tick(working,quiet);
 ok(together);
 assert.match(together.stdout,/^The automatic update waits: an Agent is working, and this release cannot go in without the Agents: it pins another Engine than gtmworks-engine-first runs\. Nothing was switched/m);
 assert.deepEqual([m.steps(),copies()],[[],[]]);
 ok(tick(working,quiet));
 assert.doesNotMatch(m.docker(),/^pull /m);
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update waits for a quiet hour: an Agent is working /m);
 // Another build is out, whose pages can go first: the Agent goes on working.
 const next=hex('7');
 writeFileSync(join(m.env.FIXTURE,'migrations',next),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 ok(tick({...working,AGENTS_FOLLOW:'yes',MAIN_HEX:next},quiet));
 assert.deepEqual([m.steps(),copies().length],[['update'],1]);
 assert.ok(m.installer().includes('pages alone'));
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,next)}\n`);
 assert.equal(took('busy'),false);
 // One that never comes up goes back by the database's copy alone, and leaves the Agents alone on the way back too.
 const broken=hex('6');
 writeFileSync(join(m.env.FIXTURE,'migrations',broken),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n006.sql\n');
 const failed=tick({...working,AGENTS_FOLLOW:'yes',MAIN_HEX:broken,FAIL_REF:mainRef.replace(mainHex,broken),FAIL_AFTER_MIGRATE:'1'},quiet);
 assert.equal(failed.status,1);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,next)}\n`,failed.stderr);
 assert.deepEqual(m.installer().filter(line=>line.endsWith(' update')||line==='pages alone'),[`${broken} update`,'pages alone',`${next} update`,'pages alone']);
});

test('Update now updates everything together, the Companies that wait for the release that runs included',t=>{
 const {m,tick,agents}=waitingAgents(t);
 const asked='button=t auto=t state=requested used=0', working={BUSY_ENGINES:'Engine gtmworks-engine-busy: 1 Agent working'};
 ok(tick({...working,MAIN_HEX:migratingMain,AGENTS_FOLLOW:'yes'},asked));
 assert.deepEqual([m.steps(),agents()],[['backup','update'],[]]);
 assert.ok(!m.installer().includes('pages alone'));
 // Nothing newer is out, and Agents still wait: the same release goes over the whole install.
 ok(tick({...working,MAIN_HEX:migratingMain},asked));
 assert.deepEqual(m.steps(),['backup','update']);
 for(const company of ['busy','idle']) writeFileSync(join(m.dir,`.engines/${company}/.env`),`ENGINE_NAME=gtmworks-engine-${company}\nENGINE_KEY=key\n${linesOf('new')}`);
 ok(tick({...working,MAIN_HEX:migratingMain},asked));
 assert.deepEqual(m.steps(),[],'none waits: already on the newest');
});
