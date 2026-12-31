import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hex, machine, mainHex, mainRef, ok, ref, utc } from './get-machine.mjs';

// An update of an install that names a backup store (#5819, ADR 0116): the store's backup is the one it trusts, takes and
// goes back to, and once the store has a week of nights the archives here go. What the installer does with the store is
// proved in tests/backup-store-in-place.test.mjs and backup-store-drop.test.mjs, and on real containers by the install job.

const store='https://s3.example.com/backups', one='gtmworks-20261223T110000Z-11', two='gtmworks-20261223T130000Z-12', hour=3600;
const newer=hex('8'), newMain=mainRef.replace(mainHex,newer), before=`main@sha256:${mainHex}`;
const asked=m=>m.installer().map(line=>line.replace(/^\S+ /,'').trim());
const inBackups=m=>existsSync(join(m.dir,'backups'))?readdirSync(join(m.dir,'backups')).sort():[];
/** An install on `from` whose backups go to the store, with a good one there that ended `age` seconds ago (null: none). */
function installed(t,{from='main',age=hour}={}) {
 const m=machine(t);
 ok(m.line(from==='main'?['--channel','main']:['--version',from]));
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 ok(m.gtmworks(['backup-store'],{input:`${store}\nkey\nsecret\n\n`}));
 m.freeze(Date.UTC(2026,11,23,12)/1000);
 if(age!==null) { m.freeze(m.now()-age); ok(m.gtmworks(['backup'],{extra:{BACKUP_NAME:one}})); m.freeze(m.now()+age); }
 m.clear();
 /** What a person, or the updater for one, is told of an update. */
 const update=(way,extra={})=>{
  m.setRow('button=t auto=t state=requested used=0'); m.clear(); m.clearUpdates();
  const run=m.gtmworks([way==='Update now'?'updater':'update'],{extra:{MAIN_HEX:newer,AGENTS_FOLLOW:'yes',TZ:'UTC',BACKUP_NAME:two,...extra}});
  return {run,said:way==='Update now'?m.file('.gtmworks-updater.log'):run.stdout+run.stderr};
 };
 return {m,update};
}

for(const way of ['Update now','gtmworks update']) {
 test(`${way} with a good backup in the store from the last 26 hours and no archive here copies the database and nothing else`,t=>{
  const {m,update}=installed(t,{age:25*hour}), {run,said}=update(way,{STORE_DOWN:'1'});
  ok(run);
  assert.deepEqual(m.steps(),['update']);
  assert.ok(!asked(m).some(line=>line.startsWith('store')),'the store is not asked, so one that does not answer holds nothing up');
  assert.deepEqual(inBackups(m).map(name=>name.replace(/-.*/,'')),['database']);
  assert.match(said,/^This update leaves every Company's Agents running, so only the database is copied before it\./m);
  assert.equal(m.file('.install-release'),`${newMain}\n`);
 });

 test(`${way} takes a full backup in the store first when the last good one there is older than 26 hours, and says why`,t=>{
  for(const age of [27*hour,null]) {
   const {m,update}=installed(t,{age});
   // An archive from before the store was named is no longer what an update trusts.
   mkdirSync(join(m.dir,'backups'),{recursive:true}); writeFileSync(join(m.dir,'backups/gtmworks-20261223T110000Z-1.tgz'),'');
   const {run,said}=update(way);
   ok(run);
   assert.deepEqual(asked(m).filter(line=>/^(backup|update|store)/.test(line)),['backup','update'],'no folder is named, so it goes to the store');
   assert.ok(said.includes('\nThis update takes the full backup: there is no full backup from the last 26 hours.\n'),said);
   assert.match(said,new RegExp(`^Backup: ${two}\\nThe backup was taken at 2026-12-23 12:00 UTC, in ${store}\\.$`,'m'));
   assert.match(said,new RegExp(`^To go back to ${before}, with the data of the backup taken at 2026-12-23 12:00 UTC: gtmworks restore '${two}' --version ${before}$`,'m'));
   assert.deepEqual(inBackups(m),['gtmworks-20261223T110000Z-1.tgz'],'no archive is written here');
   assert.equal(m.file('.gtmworks-update-backup'),`${two}\n`,'and the store keeps it as the way back');
  }
 });

 test(`${way} that needs a full backup stops before any change when the store does not answer, or fails while it is taken`,t=>{
  for(const extra of [{STORE_DOWN:'1'},{BACKUP_FAILS:'1'}]) {
   const {m,update}=installed(t,{age:27*hour}), {run,said}=update(way,extra);
   assert.equal(run.status,1);
   assert.deepEqual(m.steps(),['backup']);
   if(extra.STORE_DOWN) assert.match(said,/^The backup store at https:\/\/s3\.example\.com\/backups does not answer\.$/m);
   assert.match(said,/The backup failed, so nothing was updated: the release you run keeps serving\./);
   assert.equal(m.file('.install-release'),`${mainRef}\n`);
   assert.deepEqual(inBackups(m),[]);
   if(way==='Update now') assert.deepEqual(m.outcomes(),['backup kept ']);
  }
 });
}

test('the space an update asks for is what it writes here: a backup in the store asks for none for an archive',t=>{
 const {m,update}=installed(t,{age:27*hour});
 mkdirSync(join(m.dir,'backups')); writeFileSync(join(m.dir,'backups/gtmworks-20261223T110000Z-1.tgz'),Buffer.alloc(2*1024*1024));
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 3072 99%% /\\n"\n',{mode:0o755});
 ok(update('gtmworks update').run);
 assert.deepEqual(m.steps(),['backup','update']);
});

const neverUp={FAIL_REF:newMain,FAIL_AFTER_MIGRATE:'1',AGENTS_FOLLOW:''};
test('a new version that does not come up is put back in place from the store, with nothing downloaded whole',t=>{
 const {m,update}=installed(t), {run,said}=update('Update now',neverUp);
 assert.equal(run.status,1);
 assert.deepEqual(m.outcomes(),['install restored ']);
 assert.deepEqual(asked(m).slice(-4),['update',`store check ${two}`,`restore ${two} in-place`,'update'],m.installer().join('\n'));
 assert.doesNotMatch(m.docker(),/volume rm/,'the data stays where it is');
 assert.match(run.stdout,new RegExp(`gtmworks ${before} is back, with the data from before the update\\.$`,'m'));
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 for(const left of ['.gtmworks-restoring','.gtmworks-way-back','.gtmworks-pending']) assert.equal(m.file(left),'',left);
 assert.deepEqual(inBackups(m),[]);
 assert.match(said,new RegExp(`gtmworks ${before} is running with the data of ${two}\\.`));
});

test('a store that does not answer when a new version is put back changes nothing, and one that stops in the middle is gone on with',t=>{
 // Its backup was made and the store went away before the new version failed.
 const gone=installed(t), first=gone.update('Update now',{...neverUp,AT_BACKUP:': > "$FIXTURE/down"'});
 assert.equal(first.run.status,1);
 assert.ok(!asked(gone.m).some(line=>line.startsWith('restore')));
 assert.doesNotMatch(gone.m.docker(),/ down$/m,'nothing was stopped');
 assert.deepEqual(gone.m.outcomes(),['install unconfirmed ']);
 assert.match(first.said,new RegExp(`putting gtmworks ${before} back from the store did not finish\\. To run it yourself: gtmworks restore '${two}' --version ${before} --yes --no-backup$`,'m'));
 // In the middle: what goes back is written down, nothing serves, and the updater goes on from there.
 const {m,update}=installed(t), {run,said}=update('Update now',{...neverUp,RESTORE_FAILS:'1'}), again=`gtmworks restore '${two}' --version ${before} --yes --no-backup`;
 assert.equal(run.status,1);
 assert.equal(m.file('.gtmworks-restoring'),`${two}\n${before}\nback\n`);
 assert.equal(m.file('.install-restoring'),`${two}\n`);
 assert.ok(said.includes(`a store that does not answer: its server or its disk) and run: ${again}`),said);
 assert.ok(said.includes(`gtmworks does not serve until it does, and the updater tries again within the hour. To run it yourself: ${again}`),said);
 assert.ok(m.gtmworks(['status']).stdout.includes(again));
 for(const other of [['install'],['update']]) assert.match(m.gtmworks(other).stderr,/A restore of .* stopped in the middle/);
 m.tick(2*hour); m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.ok(m.installer().includes('goes on'));
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(m.file('.gtmworks-restoring'),'');
 assert.deepEqual(m.outcomes(),['install restored interrupted']);
});

test('a backup an earlier try took is used from the store, and what was written since is saved before it is put back, or nothing is',t=>{
 /** The automatic update took its backup and someone came back, so it waited; the next try has the store's. */
 const waited=()=>{
  const {m}=installed(t,{from:'v1.2.3'}), quiet=()=>{ m.setRow('button=t auto=t state=idle used=7200'); m.idle(); m.clear(); m.clearUpdates(); };
  quiet();
  const takenAt=m.now(), next=(extra={})=>m.gtmworks(['updater'],{extra:{BACKUP_NAME:'gtmworks-20261223T140000Z-13',TZ:'UTC',...extra}});
  const held=next({BACKUP_NAME:two,AT_BACKUP:`sed -i 's/used=[0-9]*/used=0/' "$UPDATES_FILE"`});
  ok(held); assert.match(held.stdout,new RegExp(`The backup it took is kept: ${two}`));
  m.tick(20*60); quiet();
  return {m,takenAt,next};
 };
 const good=waited();
 ok(good.next());
 assert.deepEqual([good.m.steps(),asked(good.m).includes(`store check ${two}`)],[['update'],true],'no second backup');
 assert.equal(good.m.file('.gtmworks-update-backup'),`${two}\n`);
 // One the store no longer gives is not used.
 const lost=waited();
 ok(lost.next({STORE_FAILS:'1'}));
 assert.deepEqual(lost.m.steps(),['backup','update']);
 const failing={FAIL_REF:ref('v1.10.0'),FAIL_AFTER_MIGRATE:'1'};
 const back=waited(), failed=back.next(failing);
 assert.equal(failed.status,1);
 assert.deepEqual(back.m.steps(),['update','save-since','restore','update'],'saved, then put back');
 assert.match(failed.stdout,new RegExp(`gtmworks v1\\.2\\.3 is back, with the data of the backup taken at ${utc(back.takenAt)}\\. What people and Agents wrote since then is not in it: it is saved in `));
 const unsaved=waited(), stays=unsaved.next({...failing,SAVE_FAILS:'1'});
 assert.equal(stays.status,1);
 assert.deepEqual(unsaved.m.steps(),['update','save-since'],'nothing is put back');
 assert.match(stays.stderr,new RegExp(`gtmworks restore '${two}' --version v1\\.2\\.3 --no-backup`));
 // The store away once what was written since is saved: nothing was replaced, so what the save stopped runs again.
 const away=waited(), after=away.next({...failing,SAVE_THEN_AWAY:'1'});
 assert.equal(after.status,1);
 assert.deepEqual(away.m.steps(),['update','save-since']);
 assert.match(away.m.docker().slice(away.m.docker().lastIndexOf('ps -q --filter name=^gtmworks-')),/ start$/m);
});

test('a person goes back to a backup of the store in place, with the current data in the store first and that backup kept there',t=>{
 const {m}=installed(t,{from:'v1.2.3'});
 ok(m.gtmworks(['restore',one,'--version','v1.2.3','--yes'],{extra:{BACKUP_NAME:two}}));
 assert.deepEqual(asked(m).filter(line=>!/^same|^company/.test(line)),[`store check ${one}`,'backup',one,`restore ${one} in-place`,'update'],m.installer().join('\n'));
 // Made on another release, it is an archive here first, which can take that release's migrations.
 const other=installed(t,{from:'v1.2.3'});
 writeFileSync(join(other.m.env.FIXTURE,'store',one),'ghcr.io/growthmora/gtmworks:v0.9.0@sha256:0\n');
 ok(other.m.gtmworks(['restore',one,'--version','v1.2.3','--yes','--no-backup']));
 assert.ok(asked(other.m).some(line=>line.startsWith(`store fetch ${one} `)));
});

test('the seventh good night in the store removes the archives gtmworks made here, and no night that failed counts',t=>{
 const {m}=installed(t,{age:null}), backups=join(m.dir,'backups');
 const ours=['gtmworks-20261221T030000Z-4.tgz','gtmworks-20261222T030000Z-5.tgz','gtmworks-20261220T030000Z-3.tgz.failed-check'];
 const stay=['before-the-move.tgz','gtmworks-20261222T030000Z-5-mine.tgz','database-20261222T040000Z-9.dump','written-since-backup-20261222T050000Z'];
 mkdirSync(backups); for(const name of [...ours,...stay]) writeFileSync(join(backups,name),name);
 const night=(day,extra={})=>{
  m.freeze(Date.UTC(2026,11,23+day,3,1)/1000); m.setRow('button=t auto=f state=idle used=');
  const run=m.gtmworks(['updater'],{extra:{TZ:'UTC',BACKUP_NAME:`gtmworks-202612${23+day}T030100Z-9`,...extra}});
  ok(run); return m.file('.gtmworks-backup.log');
 };
 writeFileSync(join(m.dir,'.gtmworks-nightly-backup'),`${Date.UTC(2026,11,23,3)/1000}\n`);
 for(let day=1;day<=7;day++) {
  if(day===4) night(day,{BACKUP_FAILS:'1'}); else night(day);
  assert.deepEqual(inBackups(m),[...ours,...stay].sort(),`night ${day}`);
 }
 const log=night(8);
 assert.deepEqual(inBackups(m),[...stay].sort());
 for(const name of ours) assert.ok(log.includes(`The store holds a week of nightly backups, so this archive on the server is removed: ${join(backups,name)}\n`),log);
 // Another store begins again.
 ok(m.gtmworks(['backup-store','off']));
 assert.equal(m.file('.gtmworks-store-nights'),'');
});
