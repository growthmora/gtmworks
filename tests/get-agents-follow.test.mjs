import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, rmSync, existsSync, utimesSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { hex, releases, mainHex, mainRef, machine, ok } from './get-machine.mjs';

// The copy of the database before an update that leaves the Agents alone, the nightly backup (#4493) and each Company's Agents that take a version by
// themselves (#4492), on the machine of tests/get-machine.mjs.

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

test('any other automatic update takes the full backup: Agents changed, unknown, and an install on tagged releases', t => {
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

// A server's clock that was ahead when the last one was made (a machine that had not asked the time yet) left its moment in
// the future, and no backup was due until that day came, with nothing said.
test('a nightly backup made while the clock was ahead does not end the nights until that day', t => {
 const {m,tick}=nightly(t,{at:Date.UTC(2031,0,5,3)/1000});
 ok(tick()); m.tick(86400); ok(tick());
 assert.deepEqual(m.steps(),['backup'],'a year that has not come');
 // The clock is put right, at noon: the first night after it is as any other.
 m.freeze(Date.UTC(2026,11,23,12)/1000);
 ok(tick());
 assert.deepEqual(m.steps(),[]);
 m.freeze(Date.UTC(2026,11,24,3,1)/1000);
 ok(tick());
 assert.deepEqual(m.steps(),['backup']);
});

// The install proof's areas run the updater at whatever hour CI starts them (#5262): one that ran across 03:00 had its run
// of the updater take the nightly backup instead of looking at the update.
test('the install proof keeps the nightly backup out of its runs of the updater, whatever hour they cross', t => {
 const {m,tick}=nightly(t);
 for(let hour=0;hour<24;hour++) {
  m.freeze(Date.UTC(2026,11,23,hour,59)/1000);
  const far=spawnSync('/bin/bash',['-ec','. "$1"; nightly_backup_far; printf %s "${GTMWORKS_BACKUP_NIGHTLY_HOUR:-}"','_',resolve('scripts/ci-install-lib.sh')],{cwd:m.dir,env:{...m.env,TZ:'UTC'},encoding:'utf8'});
  ok(far);
  assert.match(m.scheduler(),new RegExp(`^--user set-environment GTMWORKS_BACKUP_NIGHTLY_HOUR=${far.stdout}$`,'m'),'the timer the line put on the machine has the hour too');
  const extra=far.stdout?{GTMWORKS_BACKUP_NIGHTLY_HOUR:far.stdout}:{};
  // Its runs, over hours longer than any area takes.
  for(const later of [0,60,3600,3*3600]) { m.tick(later); ok(tick(extra)); assert.deepEqual(m.steps(),[],`set at ${hour}:59, a run ${later} s after the one before`); }
  // Its own check of the nightly backup, two nights after the last, still finds it due, and once.
  writeFileSync(join(m.dir,'.gtmworks-nightly-backup'),`${m.now()-172800}\n`);
  ok(tick(extra)); assert.deepEqual(m.steps(),['backup']);
  ok(tick(extra)); assert.deepEqual(m.steps(),[]);
 }
 assert.doesNotMatch(readFileSync('scripts/ci-install-check.sh','utf8'),/echo \d+ > \.gtmworks-nightly-backup/,'a moment in the future keeps no backup out');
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

// With automatic updates off nothing finishes a half installed update until a person does. No backup can be taken
// meanwhile, and nobody was told: such an install went on with none.
test('a night with no backup, as an update did not finish, is told once a night until one is made', t => {
 const {m,tick}=nightly(t);
 ok(tick());
 const whole=m.file('.install-release');
 rmSync(join(m.dir,'.install-release'));
 // People use gtmworks all night, so the updater waits to finish it.
 m.setRow('button=t auto=f state=idle used=60');
 m.tick(120);
 ok(tick());
 assert.deepEqual([...new Set(m.updates())],['read '],'an update may finish in the hours after it was due');
 m.tick(3*3600);
 const told=tick();
 ok(told);
 assert.deepEqual(m.steps(),[]);
 assert.ok(m.updates().some(line=>line.startsWith('backup-failed')),m.updates().join());
 assert.match(m.file('.gtmworks-backup.log'),/an update did not finish.*gtmworks install/);
 assert.match(m.gtmworks(['status']).stdout,/^The last nightly backup failed: see /m);
 m.tick(60);
 ok(tick());
 assert.deepEqual([...new Set(m.updates())],['read '],'and not again every minute');
 // Finished, the backup that waited is made at once, and the notice ends.
 writeFileSync(join(m.dir,'.install-release'),whole);
 ok(tick());
 assert.deepEqual(m.steps(),['backup']);
 assert.ok(m.updates().some(line=>line.startsWith('backup-good')),m.updates().join());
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

// #5774: an update a person asks for copies the database alone too, when the release leaves the Agents alone and a full
// backup is recent enough to hold their files. Both ways to ask: Update now, and gtmworks update typed on the server.
const hour=3600, asking='button=t auto=t state=requested used=0';
/** A person's update on an install whose last full backup was finished `age` seconds ago (null: there is none). */
function byPerson(t,way,age=25*hour) {
 const set=waitingAgents(t), {m,backedUp}=set;
 if(age===null) rmSync(join(m.dir,'backups/gtmworks-20261223T110000Z-1.tgz')); else backedUp(m.now()-age);
 const archives=()=>readdirSync(join(m.dir,'backups')).filter(name=>name.startsWith('gtmworks-')), before=archives();
 const update=(extra={},args=['update'])=>{
  m.setRow(asking); m.clear(); m.clearUpdates();
  const run=m.gtmworks(way==='Update now'?['updater']:args,{extra:{MAIN_HEX:migratingMain,AGENTS_FOLLOW:'yes',TZ:'UTC',...extra}});
  return {run,said:way==='Update now'?m.file('.gtmworks-updater.log'):run.stdout};
 };
 return {...set,update,archives,before};
}
/** The full backup and everything together, with the line that says why. */
function tookAll({m,copies},{run,said},why) {
 ok(run,why);
 assert.deepEqual([m.steps(),copies()],[['backup','update'],[]],why);
 assert.ok(!m.installer().includes('pages alone'),why);
 assert.ok(said.split('\n').includes(`This update takes the full backup: ${why}`),`${why}\n${said}`);
}
for(const way of ['Update now','gtmworks update']) {
 test(`${way} copies only the database when the release leaves the Agents alone, while an Agent works`,t=>{
  const set=byPerson(t,way), {m,copies,agents,took,archives,before}=set;
  const {run,said}=set.update({BUSY_ENGINES:'Engine gtmworks-engine-busy: 1 Agent working'});
  ok(run);
  assert.deepEqual([m.steps(),copies().length,archives()],[['update'],1,before],'no full archive is written');
  assert.ok(m.installer().includes('pages alone'),'no Engine and no work sandbox is the installer\'s to touch');
  assert.deepEqual([agents(),took('busy')],[[],false],'the Agent that works goes on');
  assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,migratingMain)}\n`);
  assert.match(said,/^This update leaves every Company's Agents running, so only the database is copied before it\./m);
  assert.match(said,new RegExp(`^To go back to ${mainBefore}, with the database of the copy taken at 2026-12-23 12:00 UTC: gtmworks restore `,'m'));
  // Each Company's Agents then take it by themselves, once they are idle.
  m.tick(60); set.backedUp();
  ok(set.tick({MAIN_HEX:migratingMain,BUSY_ONE:'gtmworks-engine-busy'}));
  assert.deepEqual([agents(),took('busy'),took('idle')],[['idle 0'],false,true]);
 });

 test(`${way} takes the full backup in every other case, and says why`,t=>{
  const none='there is no full backup from the last 26 hours.';
  for(const age of [27*hour,26*hour+1,null]) { const set=byPerson(t,way,age); tookAll(set,set.update(),none); }
  for(const says of ['it applies a cutover (20261231000000_x_cutover.sql).','it pins another Engine than gtmworks-engine-first runs.','it changes a service around the app, or one does not run as it was made.','its pages are not proven with the version gtmworks-engine-busy runs.','what the release changes could not be read.']) {
   const set=byPerson(t,way); tookAll(set,set.update({AGENTS_FOLLOW:'',FOLLOW_SAYS:says}),says);
  }
  const older=byPerson(t,way), template=join(older.m.env.FIXTURE,'template-install.sh');
  writeFileSync(template,readFileSync(template,'utf8').replaceAll('agents-follow','says-nothing'));
  tookAll(older,older.update(),'the release does not say whether its pages can go first.');
  const refused=byPerson(t,way);
  writeFileSync(join(refused.m.dir,'.gtmworks-copy-refused'),'');
  tookAll(refused,refused.update(),'the last one copied only the database, and then found that the Agents cannot take it later.');
  assert.equal(existsSync(join(refused.m.dir,'.gtmworks-copy-refused')),false);
  // An install that follows tagged releases, with a full backup as recent.
  const m=machine(t);
  ok(m.line(['--version','v1.2.3']));
  mkdirSync(join(m.dir,'backups'),{recursive:true});
  writeFileSync(join(m.dir,'backups/gtmworks-20261223T110000Z-1.tgz'),'a full backup');
  m.setRow(asking); m.clear();
  const run=m.gtmworks([way==='Update now'?'updater':'update'],{extra:{AGENTS_FOLLOW:'yes'}});
  tookAll({m,copies:()=>[]},{run,said:way==='Update now'?m.file('.gtmworks-updater.log'):run.stdout},'this install does not follow the main channel.');
 });

 test(`${way} goes ahead on a disk with room for the database's copy and not for a full backup`,t=>{
  const set=byPerson(t,way), {m,copies}=set, archive=join(m.dir,'backups/gtmworks-20261223T110000Z-1.tgz');
  // 3 MB free: less than twice the last archive's 2 MB, and more than the database's 1 MB.
  writeFileSync(archive,Buffer.alloc(2*1024*1024)); set.backedUp(m.now()-25*hour);
  writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 3072 99%% /\\n"\n',{mode:0o755});
  const {run}=set.update({DB_SIZE:String(1024*1024)});
  ok(run);
  assert.deepEqual([m.steps(),copies().length],[['update'],1]);
  // The same disk stops the update that needs the full backup.
  const next=hex('7');
  writeFileSync(join(m.env.FIXTURE,'migrations',next),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
  const full=set.update({MAIN_HEX:next,AGENTS_FOLLOW:'',DB_SIZE:String(1024*1024)});
  assert.equal(full.run.status,1);
  assert.match(full.said+full.run.stderr,/^Not enough free space in /m);
 });

 test(`${way} takes the full backup and goes on at once when the Agents changed after the database was copied`,t=>{
  const set=byPerson(t,way), {m,copies}=set, {run,said}=set.update({AGENTS_CHANGED:'yes'});
  ok(run);
  assert.match(said,/^The update starts again with the full backup: only the database was copied, and it starts the Engine again\. Nothing was migrated\.$/m);
  assert.deepEqual([m.steps(),copies()],[['update','update','backup','update'],[]],'stopped, the release from before put back, then everything together');
  assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,migratingMain)}\n`);
  assert.equal(readFileSync(m.env.DB_FILE,'utf8'),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
  for(const left of ['.gtmworks-copy-refused','.gtmworks-auto-failed','.gtmworks-pending']) assert.equal(existsSync(join(m.dir,left)),false,left);
 });
}

test('Update now that copied only the database and never comes up goes back by itself, and leaves the Agents alone',t=>{
 const set=byPerson(t,'Update now'), {m,copies,archives,before}=set;
 const {run}=set.update({FAIL_REF:mainRef.replace(mainHex,migratingMain),FAIL_AFTER_MIGRATE:'1'});
 assert.equal(run.status,1);
 assert.deepEqual(m.outcomes(),['install restored ']);
 assert.match(run.stdout,new RegExp(`^The new version did not come up healthy: gtmworks ${mainBefore} is back, with the data from before the update\\.$`,'m'));
 assert.deepEqual(m.installer().filter(line=>line.endsWith(' update')||line==='pages alone'),[`${migratingMain} update`,'pages alone',`${mainHex} update`,'pages alone']);
 assert.equal(readFileSync(m.env.DB_FILE,'utf8'),'001.sql\n002.sql\n003.sql\n004.sql\n');
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.deepEqual([copies().length,archives()],[1,before]);
});

test('gtmworks update takes the full backup for a version named by hand, and where no updater would give the Agents theirs',t=>{
 const named=byPerson(t,'gtmworks update');
 writeFileSync(join(named.m.env.FIXTURE,'migrations',releases['v1.10.0'].hex),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 tookAll(named,named.update({},['update','--version','v1.10.0']),'it does not move to the newest version of the main channel.');
 const alone=byPerson(t,'gtmworks update');
 rmSync(join(alone.m.root,'bin/crontab'));
 tookAll(alone,alone.update(),'the updater, which gives the Agents the version later, is not installed.');
});

test('an update a person asks for with nothing newer out brings the Companies that wait, all at once, with the full backup',t=>{
 for(const way of ['Update now','gtmworks update']) {
  const set=byPerson(t,way,hour), {m,agents}=set, working={BUSY_ENGINES:'Engine gtmworks-engine-busy: 1 Agent working',MAIN_HEX:mainHex};
  tookAll(set,set.update(working),'it brings the Agents that still wait for the version that runs.');
  assert.deepEqual(agents(),[]);
  for(const company of ['busy','idle']) writeFileSync(join(m.dir,`.engines/${company}/.env`),`ENGINE_NAME=gtmworks-engine-${company}\nENGINE_KEY=key\n${linesOf('new')}`);
  ok(set.update(working).run);
  assert.deepEqual(m.steps(),[],'none waits: already on the newest');
 }
});
