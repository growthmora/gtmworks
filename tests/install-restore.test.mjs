import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { archiveReadArm } from './archive-read.mjs';
import { alpineImage, copyRepository, nodeImage } from './install-files.mjs';

// What a backup and a restore hold, stop, refuse and leave behind, by scripts/install.sh with Docker replaced. The rest of
// the installer is in install.test.mjs and install-backup.test.mjs, beside this one, so they run side by side.

// #3079: a backup holds the install only for its held copy. One whose archive cannot be written leaves every container it
// held running, no archive, no staging volume and none of the archive's contents in its output.
test('a failed backup leaves nothing held, no archive, no staging volume and no secrets behind', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-backup-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'private-key');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
 'pause '*) printf '%s\\n' "\${*#pause }" >> "$COMMANDS.paused";;
 'unpause '*) grep -vx "\${*#unpause }" "$COMMANDS.paused" > "$COMMANDS.left"; mv "$COMMANDS.left" "$COMMANDS.paused";;
 *'{{.State.Running}} {{.State.Paused}}'*) echo 'true false healthy';;
 *'{{.State.Paused}}'*) grep -qx "\${*##* }" "$COMMANDS.paused" 2> /dev/null && echo true || echo false;;
 *'ps -q --status running db') echo db-id;;
 *'ps -q --status running storage') echo storage-id;;
 *'.State.Health.Status'*) echo healthy;;
 *'tar -czf'*) echo 'partial-private-archive'; exit 9;;
 *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\\n';;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const result=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'});
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/The backup could not compress the archive \(is the disk full\?\), so nothing was archived\./);
 const ran=readFileSync(commands,'utf8');
 assert.match(ran,/BACKUP_PASS=live[\s\S]*\npause db-id\npause storage-id\n[\s\S]*BACKUP_PASS=held[\s\S]*\nunpause db-id\n[\s\S]*\nunpause storage-id\n[\s\S]*tar -czf[\s\S]*\nvolume rm -f gtmworks-install-backup\n/);
 assert.doesNotMatch(ran,/^(compose .*)?(stop|start|up)( |$)/m,'nothing stopped or started');
 assert.equal(readFileSync(commands+'.paused','utf8'),'','nothing stays paused');
 assert.equal(existsSync(join(directory,'.install-paused')),false);
 assert.equal(existsSync(join(directory,'.install-lock')),false);
 assert.doesNotMatch(result.stdout+result.stderr,/private-key|partial-private-archive/);
 assert.deepEqual(readdirSync(join(directory,'backups')),[]);
});

// #3079: a backup killed while it holds the install (the machine's out-of-memory killer, a person's kill -9) runs no exit
// handler, so the paused containers are named in .install-paused before each pause, and the next run of the installer,
// the updater's minute tick (`disks`) included, lets them run again before anything else.
test('a backup killed while it holds the install leaves the held containers to the next installer run, which releases them first', async t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-backup-killed-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'KEYS=kept\n');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
 'pause '*) printf '%s\\n' "\${*#pause }" >> "$COMMANDS.paused";;
 'unpause '*) grep -vx "\${*#unpause }" "$COMMANDS.paused" > "$COMMANDS.left"; mv "$COMMANDS.left" "$COMMANDS.paused";;
 *'{{.State.Paused}}'*) grep -qx "\${*##* }" "$COMMANDS.paused" 2> /dev/null && echo true || echo false;;
 *'ps -q --status running db') echo db-id;;
 *'ps -q --status running storage') echo storage-id;;
 # The held copy: the installer is killed here, with both containers paused.
 *'BACKUP_PASS=held'*) echo $$ > "$COMMANDS.held"; exec sleep 30;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const env={...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands};
 const installer=spawn('sh',['scripts/install.sh','backup'],{cwd:directory,env,stdio:'ignore'});
 const exited=new Promise(resolve=>installer.on('exit',resolve));
 // The shell makes the file before it writes its process id there: read empty, that was 0, and the kill below ended the whole
 // test run (process group 0).
 const heldBy=()=>existsSync(commands+'.held')?Number(readFileSync(commands+'.held','utf8')):0;
 for(let tries=0;!heldBy();tries++) { assert.ok(tries<200,'the backup reaches its held copy'); await new Promise(resolve=>setTimeout(resolve,50)); }
 process.kill(installer.pid,'SIGKILL');
 process.kill(heldBy(),'SIGKILL');
 await exited;
 assert.equal(readFileSync(join(directory,'.install-paused'),'utf8'),'db-id\nstorage-id\n','the held containers are named');
 assert.equal(readFileSync(commands+'.paused','utf8'),'db-id\nstorage-id\n','and still paused');
 writeFileSync(commands,'');
 const tick=spawnSync('sh',['scripts/install.sh','disks'],{cwd:directory,env,encoding:'utf8'});
 assert.equal(tick.status,0,tick.stderr);
 assert.match(tick.stderr,/^A backup that stopped while it held the install left containers paused: they run again\.$/m);
 assert.equal(readFileSync(commands+'.paused','utf8'),'','every held container runs again');
 assert.match(readFileSync(commands,'utf8'),/^unpause db-id\n[\s\S]*^unpause storage-id\n/m);
 assert.equal(existsSync(join(directory,'.install-paused')),false);
});

// Docker starts again after a power cut what ran, and never what it was told to stop: an update cut off while its Engines
// started left the worker stopped for good.
test('what a run stopped by name before it was cut off runs again at the next run, and the note goes once it does', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-stopped-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'KEYS=kept\n');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 *'{{.State.Running}}'*' runs-id') echo true;;
 *'{{.State.Running}}'*' stopped-id') [ -f "$COMMANDS.started" ] && echo true || echo false;;
 *'{{.State.Running}}'*) exit 1;;
 'start stopped-id') [ -f "$COMMANDS.starts" ] || exit 1; : > "$COMMANDS.started";;
 *'psql -X -q -U supabase_admin -d template1') cat >> "$COMMANDS";;
esac
`,{mode:0o755});
 const commands=join(directory,'commands'),file=join(directory,'.install-stopped');
 const run=(extra={})=>{ writeFileSync(commands,''); return spawnSync('sh',['scripts/install.sh','disks'],{cwd:directory,encoding:'utf8',env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,...extra}}); };
 writeFileSync(file,'connections\nruns-id\nstopped-id restarting\ngone-id\n');
 // The run that puts a copy of the database in place starts them itself, at its end.
 const later=run({GTMWORKS_LEAVE_STOPPED:'yes'});
 assert.doesNotMatch(later.stderr,/A run that stopped in the middle/);
 const failed=run();
 assert.match(failed.stderr,/^A run that stopped in the middle left containers stopped, and they do not all run yet: the next run tries again\.$/m);
 assert.equal(existsSync(file),true,'Docker did not start one: the note stays');
 writeFileSync(commands+'.starts','');
 const started=run();
 assert.equal(started.status,0,started.stderr);
 assert.match(started.stderr,/^A run that stopped in the middle left containers stopped: they run again\.$/m);
 assert.equal(existsSync(file),false);
 const ran=readFileSync(commands,'utf8');
 assert.match(ran,/alter database postgres allow_connections true;/); assert.match(ran,/^start stopped-id$/m); assert.doesNotMatch(ran,/^start (runs|gone)-id$/m);
 assert.doesNotMatch(run().stderr,/stopped in the middle/);
});

// A power cut while Compose replaced an Engine left the new one under a half made name, and every install after it failed on
// it: "container 36ecfe30c967_gtmworks-engine-first has no healthcheck configured".
test('a container Compose had half made when a run was cut off is put right by the next run', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-half-made-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'KEYS=kept\n');
 const commands=join(directory,'commands');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 'ps -a --filter label=com.docker.compose.project --format '*) cat <<'ROWS'
aaaaaaaaaaaa gtmworks-engine-first 111111111111_gtmworks-engine-first
bbbbbbbbbbbb gtmworks-engine-first gtmworks-engine-first
cccccccccccc gtmworks-install 222222222222_gtmworks-install-web-1
dddddddddddd gtmworks-install gtmworks-install-db-1
eeeeeeeeeeee somebody-else 333333333333_gtmworks-engine-first
ROWS
 ;;
 'inspect gtmworks-engine-first') ;;
 inspect\\ *) exit 1;;
esac
`,{mode:0o755});
 const run=spawnSync('sh',['scripts/install.sh','disks'],{cwd:directory,encoding:'utf8',env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands}});
 assert.equal(run.status,0,run.stderr);
 const did=readFileSync(commands,'utf8').split('\n').filter(line=>/^(rm|rename|start) /.test(line));
 assert.deepEqual(did,['rm -f aaaaaaaaaaaa','rename cccccccccccc gtmworks-install-web-1','start cccccccccccc'],'the one whose place is taken goes, the other gets its name, and nobody else\'s is touched');
});

// #3079: .install-paused goes only once every container it names runs again or is gone. A container whose state Docker
// cannot tell (its daemon not answering) keeps the file, so the next run of the installer tries again.
test('a held container whose state Docker cannot tell keeps .install-paused for the next run; a gone one does not', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-backup-release-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'KEYS=kept\n');
 writeFileSync(join(directory,'.install-paused'),'gone-id\nunknown-id\n');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
 *'{{.State.Paused}}'*'unknown-id') [ -f "$COMMANDS.answers" ] || exit 1; echo true;;
 *'{{.State.Paused}}'*) exit 1;;
 *'ps -aq --filter id=gone-id') ;;
 *'ps -aq --filter id=unknown-id') exit 1;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const env={...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands};
 const unknown=spawnSync('sh',['scripts/install.sh','disks'],{cwd:directory,env,encoding:'utf8'});
 assert.match(unknown.stderr,/^A backup that stopped while it held the install left containers paused, and they could not all run again: run the install command again\.$/m);
 assert.equal(readFileSync(join(directory,'.install-paused'),'utf8'),'gone-id\nunknown-id\n','kept for the next run');
 writeFileSync(commands+'.answers','');
 const answered=spawnSync('sh',['scripts/install.sh','disks'],{cwd:directory,env,encoding:'utf8'});
 assert.equal(answered.status,0,answered.stderr);
 assert.match(answered.stderr,/^A backup that stopped while it held the install left containers paused: they run again\.$/m);
 assert.match(readFileSync(commands,'utf8'),/^unpause unknown-id$/m);
 assert.doesNotMatch(readFileSync(commands,'utf8'),/^unpause gone-id$/m);
 assert.equal(existsSync(join(directory,'.install-paused')),false);
});

// #3079: the held copy pauses the writers only when every one can be held and named. A writer Docker is restarting may
// run again during the copy, so the writers stop instead, as before #3079; a .install-paused that cannot be written
// stops the backup with nothing held; a staging volume an earlier run left that cannot be removed is never reused.
test('a backup holds every writer running at the hold, stops the writers for a restarting one, waits for no health a writer lacked before, and refuses an unwritable or unresolved pause record, a pause it cannot verify or a staging volume it cannot remove', t => {
 const backup=(name,{fake='',prepare=()=>{},env={}}={})=>{
  const directory=mkdtempSync(join(tmpdir(),`gtmworks-backup-${name}-`));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
  copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
  writeFileSync(join(directory,'.env.install'),'KEYS=kept\n');
  prepare(directory);
  writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
${fake}
 'pause '*) printf '%s\\n' "\${*#pause }" >> "$COMMANDS.paused";;
 'unpause '*) grep -vx "\${*#unpause }" "$COMMANDS.paused" > "$COMMANDS.left"; mv "$COMMANDS.left" "$COMMANDS.paused";;
 *'{{.State.Running}} {{.State.Paused}}'*) echo 'true false healthy';;
 *'{{.State.Paused}}'*) grep -qx "\${*##* }" "$COMMANDS.paused" 2> /dev/null && echo true || echo false;;
 *'ps -q --status running db') echo db-id;;
 *'ps -q --status running storage') echo storage-id;;
 *'.State.Health.Status'*) echo healthy;;
 *'tar -czf'*) exit 9;;
esac
`,{mode:0o755});
  const commands=join(directory,'commands');
  const result=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,
   env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,...env},encoding:'utf8'});
  return {directory,result,ran:readFileSync(commands,'utf8'),paused:existsSync(commands+'.paused')?readFileSync(commands+'.paused','utf8'):''};
 };
 const restarting=backup('restarting',{fake:" *'ps -q --status restarting storage') echo storage-id;;"});
 assert.match(restarting.result.stdout,/Docker could not pause every container the backup holds, so gtmworks, every Engine and work sandbox stop/);
 assert.doesNotMatch(restarting.ran,/^pause /m,'nothing paused');
 assert.match(restarting.ran,/BACKUP_PASS=live[\s\S]*\ncompose [^\n]* stop\n[\s\S]*BACKUP_PASS=held[\s\S]*\ncompose [^\n]* start\n/);
 // #4493: the nightly backup stops nothing where Docker cannot hold a container still, so it fails and an Agent works on.
 const never=backup('never-stops',{fake:" *'ps -q --status restarting storage') echo storage-id;;",env:{GTMWORKS_BACKUP_NEVER_STOPS:'yes'}});
 assert.notEqual(never.result.status,0);
 assert.match(never.result.stderr,/the nightly backup never stops an Agent, so nothing was archived\. gtmworks backup takes one/);
 assert.doesNotMatch(never.ran,/^stop | stop$|BACKUP_PASS=held|^pause /m,'nothing stopped or paused');
 // #3084: an Engine in its restart backoff when the backup begins is stopped with the others, so the backup starts it
 // again after the held copy, names it, and does not wait for a health it did not have. #3168: the container is listed
 // once, with the state it is in, so it cannot move between two listings and be stopped unrecorded.
 const engineDir=directory=>{ mkdirSync(join(directory,'.engines/first'),{recursive:true}); writeFileSync(join(directory,'.engines/first/.env'),'ENGINE_KEY=k\nENGINE_VOLUME=gtmworks-install_hermes\n'); writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n'); };
 const engineRestarting=backup('engine-restarting',{prepare:engineDir,
  fake:` *'name=^gtmworks-engine-first$ --filter status=running --filter status=restarting'*) echo 'engine-restarting-id restarting';;
 *'name=^gtmworks-engine-first$ --filter status=restarting') echo engine-restarting-id;;
 *'{{.State.Running}}'*engine-restarting-id) [ -f "$COMMANDS.started" ] && echo true || echo false;;
 'start engine-restarting-id') touch "$COMMANDS.started";;`});
 assert.match(engineRestarting.ran,/^stop gtmworks-engine-first gtmworks-sandbox-first$/m,'every Engine and sandbox stopped');
 assert.match(engineRestarting.ran,/BACKUP_PASS=held[\s\S]*\nstart engine-restarting-id\n/,'started again after the held copy');
 assert.match(engineRestarting.result.stdout,/^The container engine-restarting-id was restarting before the backup stopped it, so the backup starts it again and does not wait for its health\.$/m);
 assert.match(engineRestarting.result.stderr,/The backup could not compress the archive/,'the backup went on to its compression');
 // A listing that fails for one container fails the backup before anything stops, even when the listings after it
 // answer: an Engine stopped without being listed would not be started again (#3168). The writers stop for a restarting
 // one, so the stop path's own listings are the ones that fail here.
 for(const [label,fake] of [['Engine',` *'name=^gtmworks-engine-first$ --filter status=running --filter status=restarting'*) exit 1;;
 *'ps -q --status restarting storage') echo storage-id;;`],['sandbox',` *'name=^gtmworks-sandbox-first$ --filter status=running --filter status=restarting'*) exit 1;;
 *'ps -q --status restarting storage') echo storage-id;;`]]) {
  const unlisted=backup(`unlisted-${label.toLowerCase()}`,{prepare:engineDir,fake});
  assert.notEqual(unlisted.result.status,0,label);
  assert.match(unlisted.result.stderr,/^Could not list what runs, so nothing was archived\.$/m,label);
  assert.doesNotMatch(unlisted.ran,/^stop gtmworks-engine-first/m,`no Engine stopped when its ${label} listing failed`);
 }
 // The install's services are listed with the state each is in too, in one query for all of them, by the project Docker
 // gives them (compose v2.20 has no state-bearing template for `compose ps`).
 assert.ok(engineRestarting.ran.includes("ps --filter label=com.docker.compose.project=gtmworks-install --filter status=running --filter status=restarting --format {{.ID}} {{.State}}"),'one listing of the install\'s services');
 // An Engine that kept failing its health check before the backup is held like the others, named, and not waited for.
 const unhealthy=backup('unhealthy',{fake:` *'{{.State.Running}} {{.State.Paused}}'*storage-id) echo 'true false unhealthy';;
 *'{{if .State.Health}}'*storage-id) echo unhealthy;;`});
 assert.match(unhealthy.result.stdout,/^The container storage-id was unhealthy before the backup held it, so the backup does not wait for its health\.$/m);
 assert.match(unhealthy.ran,/\npause db-id\npause storage-id\n/);
 assert.match(unhealthy.result.stderr,/The backup could not compress the archive/,'the backup went on to its compression');
 assert.equal(unhealthy.paused,'');
 const unwritable=backup('unwritable',{prepare:directory=>mkdirSync(join(directory,'.install-paused'))});
 assert.notEqual(unwritable.result.status,0);
 assert.match(unwritable.result.stderr,/^Could not write down the containers the backup holds\.\nSo nothing was archived, and everything the backup held runs again\.$/m);
 assert.doesNotMatch(unwritable.ran,/^pause |BACKUP_PASS=held| stop$/m,'nothing held, copied again or stopped');
 assert.equal(unwritable.paused,'');
 // A Docker that cannot tell, once, whether a container it paused is held: the backup stops, and nothing stops with it.
 const untold=backup('untold',{fake:` *'{{.State.Paused}}'*storage-id) if [ ! -f "$COMMANDS.told" ] && grep -qx storage-id "$COMMANDS.paused" 2> /dev/null; then touch "$COMMANDS.told"; exit 1; fi
   grep -qx storage-id "$COMMANDS.paused" 2> /dev/null && echo true || echo false;;`});
 assert.notEqual(untold.result.status,0);
 assert.match(untold.result.stderr,/^Docker could not tell whether the container storage-id is held\.\nSo nothing was archived, and everything the backup held runs again\.$/m);
 assert.doesNotMatch(untold.ran,/BACKUP_PASS=held| stop$/m,'nothing copied again or stopped');
 assert.equal(untold.paused,'');
 // A writer that started during the live copy (a sandbox back from a restart) is listed again and held with the others.
 const late=backup('late',{fake:` *'BACKUP_PASS=live'*) touch "$COMMANDS.live";;
 *'ps -q --status running storage') [ ! -f "$COMMANDS.live" ] || echo storage-id;;`});
 assert.match(late.ran,/BACKUP_PASS=live[\s\S]*\npause db-id\npause storage-id\n[\s\S]*BACKUP_PASS=held/);
 assert.equal(late.paused,'');
 // A pause record an earlier backup left, naming a container Docker cannot tell about yet, is never replaced.
 const earlier=backup('earlier',{prepare:directory=>writeFileSync(join(directory,'.install-paused'),'old-id\n'),
  fake:` *'{{.State.Paused}}'*old-id) exit 1;;
 *'ps -aq --filter id=old-id') exit 1;;`});
 assert.notEqual(earlier.result.status,0);
 assert.match(earlier.result.stderr,/A container an earlier backup held could not run again yet, so nothing was archived: run the install command again\./);
 assert.doesNotMatch(earlier.ran,/volume create|BACKUP_PASS|^pause /m);
 assert.equal(readFileSync(join(earlier.directory,'.install-paused'),'utf8'),'old-id\n','the earlier record is kept');
 const kept=backup('kept',{fake:" 'volume rm -f gtmworks-install-backup') exit 1;;"});
 assert.notEqual(kept.result.status,0);
 assert.match(kept.result.stderr,/Could not remove the staging volume an earlier backup left, so nothing was archived: remove it with docker volume rm gtmworks-install-backup/);
 assert.doesNotMatch(kept.ran,/volume create|BACKUP_PASS|^pause /m,'nothing copied into a volume it did not make');
});

test('restore refuses an archive it cannot fully restore before it changes anything', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-incomplete-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'original-private-key');
 writeFileSync(join(directory,'backup.tgz'),'backup');
 // The archive's own entries; every case is checked before the installer stops, clears or extracts anything.
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" | head -n 1 >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\n';;
${archiveReadArm({entries:`printf '%s\\n' "$ARCHIVE_ENTRIES"`,listing:`if [ -n "$ARCHIVE_LISTING" ]; then printf '%s\\n' "$ARCHIVE_LISTING"; else sed 's/^/-rw-r--r-- root\\/root 0 2026-12-12 00:00:00 /' .install-lock/checked/entries; fi`,
 manifest:`printf '%s\\n' "\${ARCHIVE_MANIFEST:-}"`,engine:`printf 'ENGINE_KEY=%s\\n' "\${ARCHIVE_ENGINE_KEY:-${'a'.repeat(64)}}"`})}
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) echo t;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const run=(entries,{key,manifest,listing}={})=>{
  writeFileSync(commands,'');
  return {...spawnSync('sh',['scripts/install.sh','restore','backup.tgz'],{cwd:directory,
   env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,ARCHIVE_ENTRIES:entries,...(key?{ARCHIVE_ENGINE_KEY:key}:{}),...(manifest!==undefined?{ARCHIVE_MANIFEST:manifest}:{}),...(listing?{ARCHIVE_LISTING:listing}:{})},encoding:'utf8'}),
   commands:readFileSync(commands,'utf8'),file:readFileSync(join(directory,'.env.install'),'utf8')};
 };
 const base='var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install';
 const read=['run --rm -i -v '+join(directory,'.install-lock/checked')+':/checked '+nodeImage+' sh -ec'];
 // Nothing changed: the archive was read and refused, and no volume, container or setting was touched.
 // What is wrong with the archive is said first, also on an install that holds data, and nothing else was asked of Docker.
 const refusedBefore=(refused,label)=>{
  assert.deepEqual(refused.commands.trimEnd().split('\n'),['ps -aq --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=hermes',...read],label);
  assert.equal(refused.file,'original-private-key',label);
 };
 for(const [label,entries] of [
  // A key folder whose Engine's data is missing.
  ['an Engine without its data',`${base}\n.engines/first/.env\n.engines/second-company/.env\nengines/first/`],
  // Engine data whose key folder is missing: the restore would not know where to put it.
  ['data without its Engine',`${base}\n.engines/first/.env\nengines/first/\nengines/second-company/`],
  // The one Engine layout and the every Engine layout at once: no release made one.
  ['two layouts',`${base}\nopt/data/\nengines/first/\n.engines/first/.env`],
  // One Engine before this release, with another Engine's key and no data for it.
  ['a second Engine before this release',`${base}\nopt/data/\n.engines/first/.env\n.engines/second-company/.env`],
  // Every Engine layout without the first Engine, which every install has.
  ['no first Engine',`${base}\nengines/second-company/\n.engines/second-company/.env`],
  // The every Engine layout without engines.list, which this release always writes with it (#378, C4): an archive that
  // lost its list and a second Engine's data and key looks complete otherwise.
  ['the every Engine layout without its list',`${base}\nengines/first/\n.engines/first/.env`],
 ]) {
  const refused=run(entries);
  assert.equal(refused.status,1,`${label}: ${refused.stderr}`);
  assert.match(refused.stderr,/The backup does not hold an Engine for every Company\.|Unrecognised backup\.|Incomplete backup\./,label);
  refusedBefore(refused,label);
 }
 // A backup of this release names every Engine its Companies name in engines.list (#378, C4): one it lists without its
 // data, or without its key, is refused before anything stops, even when the folders it does hold agree with each other.
 for(const [label,entries,manifest] of [
  ['a manifest Engine without its data',`${base}\nengines/first/\n.engines/first/.env`,'first\nsecond-company'],
  ['a manifest Engine without its key',`${base}\nengines/first/\n.engines/first/.env\n.engines/second-company/.env`,'first\nsecond-company'],
 ]) {
  const refused=run(`${entries}\nengines.list`,{manifest});
  assert.equal(refused.status,1,`${label}: ${refused.stderr}`);
  assert.match(refused.stderr,/The backup does not hold an Engine for every Company\./,label);
  refusedBefore(refused,label);
 }
 // An archive holding one Company's work folder and not the other's is refused the same way (#399, #4830).
 const oneWorkFolder=run(`${base}\nengines/first/\n.engines/first/.env\nengines/second-company/\n.engines/second-company/.env\nwork/first/\nengines.list`,{manifest:'first\nsecond-company'});
 assert.equal(oneWorkFolder.status,1,oneWorkFolder.stderr);
 assert.match(oneWorkFolder.stderr,/The backup does not hold a work folder for every Company's Engine\./);
 refusedBefore(oneWorkFolder,'an Engine without its work folder');
 // A symbolic or hard link member is refused with the unsafe-path check before anything stops or changes (#378, C15).
 for(const [label,listing] of [
  ['a symbolic link','lrwxrwxrwx root/root 0 var/lib/storage/link -> /etc/passwd'],
  ['a hard link','hrw-r--r-- root/root 0 var/lib/storage/link link to var/lib/storage/saved'],
  // BusyBox tar in Alpine 3.21, which the restore lists with, shows a hard link as a regular member with ` -> target`
  // (seen with `tar -tvzf` on a real archive).
  ['a hard link as BusyBox lists it','-rw-rw-r-- root/root 0 2026-11-20 05:15:50 var/lib/storage/link -> var/lib/storage/saved'],
 ]) {
  const refused=run(`${base}\nvar/lib/storage/link`,{listing});
  assert.equal(refused.status,1,`${label}: ${refused.stderr}`);
  // The refusal names the first refused entry, so it reads without opening the archive (#1803).
  assert.ok(refused.stderr.includes(`Unsafe backup path. The first refused entry: ${listing}\n`),`${label}: ${refused.stderr}`);
  refusedBefore(refused,label);
 }
 // A key folder or key the installer will not trust is refused the same way, before anything stops or changes (#378,
 // X2): a name that is not an Engine folder, and a key that is not 64 hex characters.
 for(const [label,extra,key,message,manifest] of [
  ['an Engine folder name that is not usable','.engines/first/.env\nengines/first/\nengines/first/data\n.engines/Second_Engine/.env\nengines/Second_Engine/\nengines/Second_Engine/data',undefined,/not usable/,'first\nSecond_Engine'],
  ['an Engine key that is not usable','.engines/first/.env\nengines/first/\nengines/first/data','not-a-key',/has no usable key/,'first'],
 ]) {
  // An archive of this release carries its engines.list, so these reach the checks of each folder's name and key.
  const refused=run(`${base}\n${extra}\nengines.list`,{key,manifest});
  assert.equal(refused.status,1,`${label}: ${refused.stderr}`);
  assert.match(refused.stderr,message,label);
  assert.doesNotMatch(refused.commands,/stop|force-recreate|--volumes-from/,label);
  assert.equal(refused.file,'original-private-key',label);
 }
 assert.equal(existsSync(join(directory,'.install-lock')),false);
});

// `asked` names the first question the database answers with "holds data": a restore typed by mistake is refused at the
// first, before anything stops (it cut every Turn that ran), and a person who joins while things stop is found by the second.
for(const [asked,name] of [[1,'restore refuses an occupied install before it stops anything'],[2,'restore refuses an install that someone joined meanwhile, before replacing any volume or key']]) test(name, t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-restore-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'original-private-key');
 writeFileSync(join(directory,'backup.tgz'),'backup');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\n';;
${archiveReadArm({entries:"printf '%s\\n' var/lib/postgresql/data/ etc/postgresql-custom/ var/lib/storage/ .env.install"})}
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) echo asked >> "$COMMANDS.asked"; [ "$(grep -c . "$COMMANDS.asked")" -lt ${asked} ] && echo t || echo f;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const result=spawnSync('sh',['scripts/install.sh','restore','backup.tgz'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'});
 assert.notEqual(result.status,0);
 assert.match(result.stderr,/empty install/);
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),'original-private-key');
 assert.doesNotMatch(readFileSync(commands,'utf8'),/find \/var|stop db|force-recreate/);
 if(asked===1){
  assert.match(result.stderr,/Nothing was stopped or changed\. .*--version <release>/);
  assert.doesNotMatch(readFileSync(commands,'utf8'),/ stop /);
 } else {
  assert.match(result.stderr,/What was stopped starts again/);
  assert.match(readFileSync(commands,'utf8'),/up -d/);
 }
});

// An install the previous release made still runs its Engine in a `hermes` container of the install project and has no
// Engine folder (#385): this release's backup would take no Engine data and its restore would take the Engine away, so
// both refuse before anything stops and name the update that moves the Engine first (#378, C6).
test('a backup or a restore on an install the previous release made is refused before it stops anything', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-previous-release-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 const previous=`.env.install`,secrets=`KEYS=kept\nHERMES_API_KEY=${'k'.repeat(64)}\n`;
 writeFileSync(join(directory,previous),secrets,{mode:0o600});
 writeFileSync(join(directory,'backup.tgz'),'archive');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'label=com.docker.compose.service=hermes'*) echo hermes-container;;
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) echo t;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const run=(...args)=>{
  rmSync(commands,{force:true});
  return {...spawnSync('sh',['scripts/install.sh',...args],{cwd:directory,
   env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'}),
   commands:()=>readFileSync(commands,'utf8')};
 };
 for(const args of [['backup'],['restore','backup.tgz']]) {
  const refused=run(...args);
  assert.notEqual(refused.status,0,args.join(' '));
  assert.match(refused.stderr,/This install still runs the Engine the previous release made\. Run sh install\.sh update first, then run this again\./,args.join(' '));
  // Nothing stopped, nothing archived or replaced: the install's own container was the only thing asked about.
  assert.deepEqual(refused.commands().trimEnd().split('\n'),['ps -aq --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=hermes'],args.join(' '));
  assert.equal(readFileSync(join(directory,previous),'utf8'),secrets,args.join(' '));
  assert.equal(existsSync(join(directory,'.engines')),false,args.join(' '));
  assert.equal(existsSync(join(directory,'backups')),false,args.join(' '));
 }
});

// A backup never writes an Engine's own file: an install without .engines/first that fails while it copies is left with
// exactly the file it had, and the Engine the previous release made is never adopted by a backup's cleanup (#378, C13).
test('a failed backup leaves no Engine folder and no adopted key behind', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-no-adoption-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 const secrets=`KEYS=kept\nHERMES_API_KEY=${'k'.repeat(64)}\n`;
 writeFileSync(join(directory,'.env.install'),secrets,{mode:0o600});
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) echo t;;
 *'alpine:3.21'*)
  case "$*" in *'tar -czf'*) echo 'partial-archive' >&2; exit 9;; esac;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const result=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'});
 assert.notEqual(result.status,0,result.stdout);
 // Nothing stopped, so nothing starts again (#3079), and nothing wrote .engines/ or moved the key out of the install's file.
 assert.doesNotMatch(readFileSync(commands,'utf8'),/ up -d| stop$/m);
 assert.equal(existsSync(join(directory,'.engines/first/.env')),false,'the cleanup adopted no Engine');
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),secrets);
 assert.deepEqual(readdirSync(join(directory,'backups')),[]);
 assert.equal(existsSync(join(directory,'.install-lock')),false);
});

// Where Docker cannot pause a container (#3079), a backup stops what it holds instead, and reads each Engine's volume a
// second time only once its container is stopped (#378, C9): one Docker still reports running after the wait (#1804) is
// named, no archive is written, and what was stopped starts again.
test('a backup that cannot pause stops before an Engine that did not stop and writes no archive', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-engine-running-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','.engines/first']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'KEYS=kept\n',{mode:0o600});
 writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 writeFileSync(join(directory,'.engines/first/.env'),`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\n`,{mode:0o600});
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\n';;
 # Docker cannot pause here (#3079): the backup stops what it would hold instead.
 'pause '*) exit 1;;
 *'ps -q --filter name=^gtmworks-engine-first$ --filter status=running') echo gtmworks-engine-first;;
 *'{{.State.Running}} {{.State.Paused}}'*) echo 'true false healthy';;
 *'{{.State.Running}} {{if .State.Health}}'*) echo 'true healthy';;
 *'ps -aq --filter name=^gtmworks-engine-'*) [ -z "\${PS_FAILS:-}" ] || exit 1; echo engine-id;;
 *'inspect -f {{.State.Running}}'*) [ -z "\${INSPECT_FAILS:-}" ] || exit 1
  # STILL_KILLING reads true that many times, then false: a container Docker is still killing when its stop returns.
  if [ -n "\${STILL_KILLING:-}" ]; then
   container=$(printf '%s' "$*" | sed 's/.* //'); reads=$(cat "$COMMANDS.$container" 2> /dev/null || echo 0)
   echo $((reads+1)) > "$COMMANDS.$container"
   [ "$reads" -lt "$STILL_KILLING" ] && echo true || echo false
  else echo true; fi;;
 *'stop gtmworks-engine-'*) [ -z "\${STILL_KILLING:-}" ] || exit 1;;
 *' ps -q web'*) echo web-id;;
 *' ps -q worker'*) echo worker-id;;
 *'network inspect '*) exit 1;;
 *'alpine:3.21'*'tar -czf'*) echo 'archive' >&2;;
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) echo t;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const backup=extra=>spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,GTMWORKS_STOP_WAIT:'2',GTMWORKS_ENGINE_WAIT:'2',...extra},encoding:'utf8'});
 // An Engine whose state Docker cannot report, or that Docker cannot even list, is not known to be stopped: the backup
 // stops the same way (#378, C9).
 for(const failure of [{INSPECT_FAILS:'1'},{PS_FAILS:'1'}]) {
  const unknown=backup(failure);
  assert.notEqual(unknown.status,0,unknown.stdout);
  assert.match(unknown.stderr,/This Engine or work sandbox did not stop: gtmworks-engine-first\./,Object.keys(failure)[0]);
  assert.doesNotMatch(readFileSync(commands,'utf8'),/BACKUP_PASS=held|tar -czf/,'the volume was never read held');
  writeFileSync(commands,'');
 }
 const result=backup({});
 assert.notEqual(result.status,0,result.stdout);
 assert.match(result.stdout,/Docker could not pause every container the backup holds, so gtmworks, every Engine and work sandbox stop for the second copy and start again as they were\./);
 assert.match(result.stderr,/This Engine or work sandbox did not stop: gtmworks-engine-first\. Nothing was archived, and what was stopped starts again\./);
 assert.ok(readFileSync(commands,'utf8').match(/inspect -f \{\{\.State\.Running\}\} gtmworks-engine-first$/gm)?.length>=3,'it was read again through the wait before it was named');
 assert.doesNotMatch(readFileSync(commands,'utf8'),/BACKUP_PASS=held|tar -czf/,'the volume was never read held');
 assert.deepEqual(readdirSync(join(directory,'backups')),[]);
 // What was stopped starts again as it was, never recreated: the exit handler starts the stack and waits for the Engine.
 assert.match(readFileSync(commands,'utf8'),/^compose --env-file \.env\.install -f docker-compose\.install\.yml start$/m);
 assert.match(readFileSync(commands,'utf8'),/\{\{if \.State\.Health\}\}.* gtmworks-engine-first$/m);
 assert.doesNotMatch(readFileSync(commands,'utf8'),/ up -d/);
 // A container Docker is still killing when its stop fails (dockerd's 500 past its kill window, #1804) is waited on:
 // once it reads stopped, within the wait, the backup goes on to read the volume.
 writeFileSync(commands,'');
 const killed=backup({STILL_KILLING:'1'});
 assert.doesNotMatch(killed.stderr,/did not stop/,killed.stderr);
 const beforeArchive=readFileSync(commands,'utf8').split(/BACKUP_PASS=held/)[0];
 assert.ok(beforeArchive.match(/inspect -f \{\{\.State\.Running\}\} gtmworks-engine-first$/gm)?.length>=2,'the Engine was read again after it first read running');
 assert.match(readFileSync(commands,'utf8'),/BACKUP_PASS=held/,'the volume was read held once the Engine stopped');
});

// A restore replaces each Engine's volume, so it stops before one that did not stop, as the backup does (#1805): the
// Engine is named, nothing was restored, and what was stopped starts again.
test('a restore stops before an Engine that did not stop and replaces no volume', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-restore-running-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','.engines/first']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 copyFileSync('scripts/engine-template.yml',join(directory,'scripts/engine-template.yml'));
 writeFileSync(join(directory,'.env.install'),'original-private-key',{mode:0o600});
 writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 writeFileSync(join(directory,'.engines/first/.env'),`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\n`,{mode:0o600});
 writeFileSync(join(directory,'backup.tgz'),'backup');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\\n';;
${archiveReadArm({entries:"printf '%s\\n' var/lib/postgresql/data/ etc/postgresql-custom/ var/lib/storage/ .env.install .engines/first/.env",
 env:'echo KEYS=kept',engine:`echo ENGINE_KEY=${'a1'.repeat(32)}`})}
  *'ps -aq --filter name=^gtmworks-engine-'*) [ -z "\${PS_FAILS:-}" ] || exit 1; echo engine-id;;
  *'inspect -f {{.State.Running}}'*) [ -z "\${INSPECT_FAILS:-}" ] || exit 1
   # STILL_KILLING reads true that many times, then false: a container Docker is still killing when its stop returns.
   if [ -n "\${STILL_KILLING:-}" ]; then
    container=$(printf '%s' "$*" | sed 's/.* //'); reads=$(cat "$COMMANDS.$container" 2> /dev/null || echo 0)
    echo $((reads+1)) > "$COMMANDS.$container"
    [ "$reads" -lt "$STILL_KILLING" ] && echo true || echo false
   else echo true; fi;;
  *'stop gtmworks-engine-'*) [ -z "\${STILL_KILLING:-}" ] || exit 1;;
  *' ps -q web'*) echo web-id;;
  *' ps -q worker'*) echo worker-id;;
  *'network inspect '*) exit 1;;
  *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
  *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
  *'exec -T db psql'*) echo t;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const restore=extra=>spawnSync('sh',['scripts/install.sh','restore','backup.tgz'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,GTMWORKS_STOP_WAIT:'2',...extra},encoding:'utf8'});
 const logged=()=>readFileSync(commands,'utf8');
 // An Engine whose state Docker cannot report, or that Docker cannot even list, is not known to be stopped: no volume is
 // replaced.
 for(const failure of [{INSPECT_FAILS:'1'},{PS_FAILS:'1'}]) {
  writeFileSync(commands,'');
  const unknown=restore(failure);
  assert.notEqual(unknown.status,0,unknown.stdout);
  assert.match(unknown.stderr,/This Engine or work sandbox did not stop: gtmworks-engine-first\./,Object.keys(failure)[0]);
  assert.doesNotMatch(logged(),/--volumes-from|stop db/,'no volume is replaced');
 }
 writeFileSync(commands,'');
 const result=restore({});
 assert.notEqual(result.status,0,result.stdout);
 assert.match(result.stderr,/This Engine or work sandbox did not stop: gtmworks-engine-first\. Nothing was restored, and what was stopped starts again\./);
 assert.ok(logged().match(/inspect -f \{\{\.State\.Running\}\} gtmworks-engine-first$/gm)?.length>=3,'it was read again through the wait before it was named');
 assert.doesNotMatch(logged(),/--volumes-from|stop db|force-recreate/,'no volume was replaced, and the database kept serving');
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),'original-private-key');
 // What was stopped starts again: the exit handler brings the stack and the Engine back.
 assert.match(logged(),/compose --env-file \.env\.install -f docker-compose\.install\.yml -f docker-compose\.engines\.yml up -d/);
 assert.match(logged(),/network connect --alias web gtmworks-engine-first web-id/);
 // A container Docker is still killing when its stop fails (dockerd's 500 past its kill window, #1804) is waited on:
 // once it reads stopped, within the wait, the restore goes on to replace the volume.
 writeFileSync(commands,'');
 rmSync(join(directory,'commands.gtmworks-engine-first'),{force:true});
 const killed=restore({STILL_KILLING:'1'});
 assert.doesNotMatch(killed.stderr,/did not stop/,killed.stderr);
 const beforeVolumes=logged().split(/--volumes-from/)[0];
 assert.ok(beforeVolumes.match(/inspect -f \{\{\.State\.Running\}\} gtmworks-engine-first$/gm)?.length>=2,'the Engine was read again after it first read running');
 assert.match(logged(),/--volumes-from/,'the volume was replaced once the Engine stopped');
});

// A copy or a listing that fails is refused as an archive that cannot be read (#378, C12): the check runs left of `||`,
// where errexit is off, so it may never read a failure as an empty or a half archive.
test('an archive that cannot be copied or listed is refused as unreadable', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-unreadable-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'original-private-key');
 writeFileSync(join(directory,'backup.tgz'),'backup');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
${archiveReadArm({entries:`[ -z "\${LIST_FAIL:-}" ] || exit 7; printf '%s\\n' "$ARCHIVE_ENTRIES"`})}
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) echo t;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const run=(extra={})=>{
  rmSync(commands,{force:true});
  return {...spawnSync('sh',['scripts/install.sh','restore','backup.tgz'],{cwd:directory,
   env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install',...extra},encoding:'utf8'}),
   commands:readFileSync(commands,'utf8'),file:readFileSync(join(directory,'.env.install'),'utf8')};
 };
 const unlisted=run({LIST_FAIL:'1'});
 assert.equal(unlisted.status,1,unlisted.stdout);
 assert.match(unlisted.stderr,/^Could not read the backup\.$/m);
 assert.doesNotMatch(unlisted.stderr,/Incomplete backup\./);
 assert.equal(unlisted.file,'original-private-key');
 assert.doesNotMatch(unlisted.commands,/stop|--volumes-from|force-recreate/);
 // A copy that fails is the same: the check stops there, before the stale copy could be listed.
 writeFileSync(join(directory,'bin/cp'),`#!/bin/sh
echo 'cp: cannot copy' >&2; exit 8
`,{mode:0o755});
 const uncopied=run({});
 assert.equal(uncopied.status,1,uncopied.stdout);
 // A full disk is what most often stops the copy: the message says so, and does not call the backup unreadable.
 assert.match(uncopied.stderr,/^Could not copy the backup into .* to restore it: the reason is above \(most often that disk is full\)\. The backup itself was not judged/m);
 assert.doesNotMatch(uncopied.stderr,/Could not read the backup/);
 assert.equal(uncopied.file,'original-private-key');
 assert.doesNotMatch(uncopied.commands,/:\/checked |stop|--volumes-from/);
});

// The Engines a backup names come from the install's own records, so a read that fails must stop the backup before it
// stops anything (#378, C4): an empty list would quietly leave a restore's manifest check with nothing to require.
test('a backup that cannot read the Engine records stops before it stops anything', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-engine-records-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','.engines/first']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 const secrets=`KEYS=kept\nHERMES_API_KEY=${'k'.repeat(64)}\n`;
 writeFileSync(join(directory,'.env.install'),secrets,{mode:0o600});
 writeFileSync(join(directory,'.engines/first/.env'),`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\n`,{mode:0o600});
 writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'from public.company_engines'*) echo 'ERROR: relation "public.company_engines" does not exist' >&2; exit 3;;
esac
`,{mode:0o755});
 const commands=join(directory,'commands');
 const result=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'});
 assert.equal(result.status,1,result.stdout);
 assert.match(result.stderr,/^Could not read this install's Engine records: start gtmworks \(sh scripts\/install\.sh\), then run this again\. Nothing was archived\.$/m);
 const run=readFileSync(commands,'utf8');
 assert.match(run,/from public\.company_engines/,'the records were asked for');
 // Nothing stopped, nothing started again and nothing was archived.
 assert.doesNotMatch(run,/ stop|stop |tar -czf|up -d/);
 assert.deepEqual(readdirSync(join(directory,'backups')),[]);
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),secrets);
 assert.equal(existsSync(join(directory,'.install-lock')),false);
});

// An install with Engine folders this installer has not updated yet records no work sandbox image, so its Engines could
// not start again after the copy: the backup is refused before anything stops.
test('a backup of an install that has not been updated to this release stops before it stops anything', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-backup-no-image-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','.engines/first']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 writeFileSync(join(directory,'.env.install'),'KEYS=kept\n',{mode:0o600});
 writeFileSync(join(directory,'.engines/first/.env'),`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\n`,{mode:0o600});
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
`,{mode:0o755});
 const commands=join(directory,'commands');
 const result=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands},encoding:'utf8'});
 assert.equal(result.status,1,result.stdout);
 assert.match(result.stderr,/This install has not been updated to this release yet: run sh scripts\/install\.sh update first\. Nothing was stopped or archived\./);
 assert.doesNotMatch(existsSync(commands)?readFileSync(commands,'utf8'):'',/ stop|stop |tar -czf|up -d/);
 assert.equal(existsSync(join(directory,'.install-lock')),false);
});

// An archive may hold an earlier release's database (a go-back, or one made before the Engines): a restore applies this
// release's migrations to it while only the database is up, before web and the worker are recreated, then settles each
// Company's Engine record (#378, C3). It is the same block an update applies to a previous release's database.
test('a restore applies the migrations before it recreates web and the worker, then settles the Engine records', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-restore-migrations-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','supabase/migrations']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 copyFileSync('scripts/engine-template.yml',join(directory,'scripts/engine-template.yml'));
 // The image the install recorded: a restore mounts each Company's work disk with it before it writes (#507).
 writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 writeFileSync(join(directory,'supabase/migrations/001_first.sql'),'select 1;');
 writeFileSync(join(directory,'.env.install'),'fresh keys',{mode:0o600});
 writeFileSync(join(directory,'backup.tgz'),'archive');
 // An archive of this release's own shape: one Company, one Engine with its key and data.
 const secrets=`KEYS=kept\nHERMES_API_KEY=${'k'.repeat(64)}\n`;
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
${archiveReadArm({entries:"printf '%s\\n' var/lib/postgresql/data/ etc/postgresql-custom/ var/lib/storage/ .env.install engines/first/ engines/first/data .engines/first/.env engines.list",
 env:`printf '%s\\n' "$ARCHIVE_ENV"`,manifest:'echo first',engine:`echo ENGINE_KEY=${'a1'.repeat(32)}`})}
 *'select e.address from public.company_engines'*) printf '%s\\n' \${RESTORED_ENGINES:-http://gtmworks-engine-first:8642};;
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 *'exec -T db psql'*) cat > /dev/null; echo t;;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\n';;
 *' ps -q web'*) echo web-id;;
 *' ps -q worker'*) echo worker-id;;
 *'network inspect '*) exit 1;;
 *alpine:3.21*) exit 0;;
esac
exit 0
`,{mode:0o755});
 const commands=join(directory,'commands');
 const result=spawnSync('sh',['scripts/install.sh','restore','backup.tgz'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,ARCHIVE_ENV:secrets},encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 const run=readFileSync(commands,'utf8').split('\n').filter(Boolean);
 const at=pattern=>run.findIndex(line=>pattern.test(line));
 const databaseUp=at(/^compose --env-file \.env\.install -f docker-compose\.install\.yml -f docker-compose\.engines\.yml up -d --wait --wait-timeout 300 db$/);
 const migrations=at(/--single-transaction$/);
 const recreate=at(/^compose --env-file \.env\.install -f docker-compose\.install\.yml -f docker-compose\.engines\.yml up -d --force-recreate/);
 const settled=at(/exec -T -e ENGINE_ADDRESS -e ENGINE_KEY web node scripts\/install-engine\.mjs$/);
 for(const [index,name] of [[databaseUp,'the database is started alone'],[migrations,'the migrations run'],[recreate,'everything is recreated'],[settled,'the Engine records are settled']]) assert.ok(index>=0,`${name}: ${run.join('\n')}`);
 assert.ok(databaseUp<migrations&&migrations<recreate,'the migrations run on the restored database, before web and the worker are recreated');
 assert.ok(settled>recreate,'the Engine records are settled once the app is up');
 // The migration block is the one an update runs: every file once, recorded, in one transaction.
 const sql=readFileSync(join(directory,'supabase/migrations/001_first.sql'),'utf8');
 assert.match(sql,/select 1/);
 const migrationRun=run[migrations];
 assert.match(migrationRun,/exec -T db psql .*--single-transaction/);
 // The restored database decides which Engines came back (#378, C4): one it names that the archive did not hold (lost
 // with its list and key) fails the restore with a plain line.
 const missing=spawnSync('sh',['scripts/install.sh','restore','backup.tgz'],{cwd:directory,
  env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,ARCHIVE_ENV:secrets,
   RESTORED_ENGINES:'http://gtmworks-engine-first:8642 http://gtmworks-engine-second-company:8642'},encoding:'utf8'});
 assert.notEqual(missing.status,0,missing.stdout);
 assert.match(missing.stderr,/The restored database names an Engine the backup did not hold \(http:\/\/gtmworks-engine-second-company:8642\): this archive is not complete\./);
});

// ADR 0036 item 6 drops a table only after a full backup that was checked (#1295). An update whose migrations hold a
// cutover marked `-- drops tables` that the database has not applied backs up the whole install before its first
// migration, checks the archive as a restore does and names it. It copies while the release serves and holds the
// database, the stored files, each Engine and its sandbox still (`docker pause`) only for the second copy (#3079, ADR
// 0057): nothing is stopped, brought up or recreated. An archive that fails its check stops the update before any
// migration. An update whose marked cutover is already applied, or a fresh database, takes no backup.
test('an update that drops tables backs up and checks the install before its first migration, and stops on a failed check', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-drop-backup-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','supabase/migrations','.engines/first']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 for(const file of ['install-nginx.conf','install-gateway-real-ip.sh','engine-template.yml']) copyFileSync(join('scripts',file),join(directory,'scripts',file));
 writeFileSync(join(directory,'.env.install'),'existing secrets\n');
 const key='a1'.repeat(32);
 writeFileSync(join(directory,'.engines/first/.env'),`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${key}\nENGINE_VOLUME=gtmworks-engine-first\nENGINE_NETWORK=gtmworks-engine-first\nSANDBOX_DISK=10g\n`,{mode:0o600});
 const cutover='20990101000001_old_tables_cutover.sql';
 writeFileSync(join(directory,'supabase/migrations/20990101000000_old_tables.sql'),'select 1;\n');
 writeFileSync(join(directory,'supabase/migrations',cutover),'-- drops tables\ndrop table public.old_board;\n');
 const entries=['.env.install','engines.list','var/lib/postgresql/data/','etc/postgresql-custom/','var/lib/storage/','engines/','engines/first/','.engines/','.engines/first/','.engines/first/.env','work/','work/first/'];
 writeFileSync(join(directory,'entries'),entries.join('\n')+'\n');
 writeFileSync(join(directory,'bin/docker'),`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *BACKUP_PASS=live*) ;;
  *BACKUP_PASS=held*) echo 'The held copy copied 0 of 12 entries again.';;
  *'{{.State.Running}} {{.State.Paused}}'*) echo 'true false healthy';;
  *'{{.State.Paused}}'*) echo true;;
  *'{{.State.Running}} {{if .State.Health}}'*) echo 'true healthy';;
  *'{{.State.Running}}'*) echo false;;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\\n';;
  *'ps -q --status running db'*) echo db-container;;
  *'ps -q --status running storage'*) echo storage-container;;
  *'ps -q --status running'*) printf 'web-container\\nworker-container\\n';;
  *'status=restarting') ;;
  *'ps -q --filter name=^gtmworks-engine-first$'*) echo engine-container;;
  *'ps -q --filter name=^gtmworks-sandbox-first$'*) echo sandbox-container;;
  *"to_regclass('gtmworks_install.schema_migrations')"*) echo "\${RECORDED:-t}";;
  *'select name from gtmworks_install.schema_migrations'*) printf '%s\\n' \${APPLIED:-};;
  *'from public.company_engines'*) echo http://gtmworks-engine-first:8642;;
  *'tar -czf'*) echo archive;;
${archiveReadArm({entries:'cat "$ENTRIES"',manifest:'echo first',engine:`echo ENGINE_KEY=${key}`})}
  *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
  *'moved main agents'*) echo 0;; *'moved main companies'*) ;;
  *'count(*) from public.companies'*) echo 1;;
  *'exec -T db psql'*) cat >> "$MIGRATION_SQL";;
  *alpine:3.21*) while [ "$1" != ${alpineImage} ]; do shift; done; shift; "$@";;
esac
`,{mode:0o755});
 writeFileSync(join(directory,'bin/wget'),'#!/bin/sh\nexit 0\n',{mode:0o755});
 writeFileSync(join(directory,'bin/tar'),'#!/bin/sh\nexit 0\n',{mode:0o755});
 const commands=join(directory,'commands'),migration=join(directory,'migration.sql');
 const run=(extra={})=>{
  writeFileSync(commands,''); rmSync(migration,{force:true});
  const result=spawnSync('sh',['scripts/install.sh','update','main'],{cwd:directory,encoding:'utf8',
   env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,COMMANDS:commands,MIGRATION_SQL:migration,ENTRIES:join(directory,'entries'),GH_TOKEN:'',GTMWORKS_ENGINE_WAIT:'3',...extra}});
  return {...result,ran:readFileSync(commands,'utf8')};
 };
 const archives=()=>existsSync(join(directory,'backups'))?readdirSync(join(directory,'backups')):[];
 // A cutover still to apply: the backup comes first, then its check, then the migrations.
 const updated=run();
 assert.equal(updated.status,0,updated.stderr);
 assert.match(updated.stdout,/^This update drops tables \(20990101000001_old_tables_cutover\.sql\): it backs up the whole install first/m);
 assert.equal(archives().length,1);
 assert.match(updated.stdout,new RegExp(`^Backup: ${directory}/backups/${archives()[0].replaceAll('.','\\.')}\\nThe backup passed its check\\.$`,'m'));
 // A copy while it serves, the writers held still for the second copy, the archive compressed once they run again.
 const order=['volume create gtmworks-install-backup','BACKUP_PASS=live','pause db-container','pause storage-container','pause engine-container',
  'pause sandbox-container','BACKUP_PASS=held','unpause db-container','unpause sandbox-container','tar -czf',':/checked ','--single-transaction'];
 const at=order.map(step=>updated.ran.indexOf(step.startsWith('pause ')||step.startsWith('unpause ')?`\n${step}\n`:step));
 assert.ok(at.every((index,i)=>index>=0&&(i===0||index>at[i-1])),`${order.join(' < ')}\n${updated.ran}`);
 // Nothing is stopped, started, brought up or recreated before the migrations, and nothing is left held.
 assert.doesNotMatch(updated.ran.slice(0,at.at(-1)),/ up -d|--force-recreate| stop$|^stop |^start | start$/m);
 assert.equal(existsSync(join(directory,'.install-paused')),false);
 // The first step before the app starts, the cutover once it answers.
 assert.match(readFileSync(migration,'utf8'),/Applying migration: 20990101000000_old_tables\.sql[\s\S]*Applying migration: 20990101000001_old_tables_cutover\.sql/);
 assert.equal(existsSync(join(directory,'.install-lock')),false);
 // An archive that fails its check stops the update before any migration; what was stopped runs again.
 rmSync(join(directory,'backups'),{recursive:true});
 writeFileSync(join(directory,'entries'),entries.join('\n')+'\nunexpected\n');
 const refused=run();
 assert.notEqual(refused.status,0);
 assert.match(refused.stderr,/^Unrecognised backup\.$/m);
 assert.match(refused.stderr,/did not pass its check \(above\), so this update stopped before any migration: nothing was dropped, and the release you run keeps serving\./);
 assert.doesNotMatch(refused.stdout,/^Backup: /m,'an archive that failed its check is never named as the backup');
 // It keeps a name no restore or pruning of backups/ takes for a backup.
 assert.deepEqual(archives().map(name=>/^gtmworks-.*\.tgz\.failed-check$/.test(name)),[true]);
 assert.equal(existsSync(migration),false,'no migration ran');
 assert.ok(refused.ran.lastIndexOf('\nunpause sandbox-container\n')<refused.ran.indexOf('tar -czf'),refused.ran);
 assert.equal(existsSync(join(directory,'.install-paused')),false,'nothing is left held');
 assert.doesNotMatch(refused.ran,/ up -d|--force-recreate|build web/);
 // The newest failed archive alone is kept: one a night would fill the disk. A file a person named stays.
 const [failedBefore]=archives(),named='gtmworks-20200101T000000Z-1-mine.tgz.failed-check';
 writeFileSync(join(directory,'backups',named),'a person kept this');
 assert.notEqual(run().status,0);
 assert.equal(archives().length,2,archives().join());
 assert.ok(archives().includes(named)&&!archives().includes(failedBefore),archives().join());
 writeFileSync(join(directory,'entries'),entries.join('\n')+'\n');
 // A cutover the database already applied, and a fresh database, take no backup.
 for(const extra of [{APPLIED:cutover},{RECORDED:'f'}]) {
  rmSync(join(directory,'backups'),{recursive:true,force:true});
  const plain=run(extra);
  assert.equal(plain.status,0,plain.stderr);
  assert.doesNotMatch(plain.stdout,/drops tables|^Backup: /m);
  assert.doesNotMatch(plain.ran,/tar -czf|BACKUP_PASS|^pause | stop$/m);
  assert.deepEqual(archives(),[]);
 }
});
