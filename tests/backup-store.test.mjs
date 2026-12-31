import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupsIn, kept, letGo } from '../lib/backup-store.mjs';
import { accessKey, secretKey } from './s3-store.mjs';
import { bucketFor, diskFor, machineFor, skip, within } from './backup-store-machine.mjs';

// The backup store (#5818, ADR 0116): how one is named, what each way it can fail says, and which backups stay.

const snapshot=(moment,...tags)=>({id:tags.join(','),time:new Date(moment).toISOString(),tags,hostname:`${tags[0].split(':')[0]}-one`});
const DAY=86400000, name=moment=>`gtmworks-${new Date(moment).toISOString().replace(/[-:]|\.\d+/g,'')}-1`;

test('over a made-up year of nights, the store keeps 7 daily, 4 weekly and 3 monthly backups', ()=>{
 const start=Date.UTC(2025,0,1,3,30);
 let store=[];
 for(let night=0;night<365;night++) {
  const moment=start+night*DAY, before=backupsIn(store).map(one=>one.name);
  store.push(snapshot(moment,`live:${name(moment)}`));
  // Every ninth night's backup fails: it is let go of nothing by itself, and never counts.
  if(night%9===4) { assert.deepEqual(backupsIn(store).map(one=>one.name),before); continue; }
  store.push(snapshot(moment,`held:${name(moment)}`,'good','size:1000','release:x'));
  const gone=new Set(letGo(store,'one'));
  store=store.filter(({id})=>!gone.has(id));
  const stay=backupsIn(store);
  assert.ok(stay.every(({whole})=>whole),'both parts of every backup stay');
  assert.equal(store.length,2*stay.length,'nothing of a run that failed stays');
  assert.equal(stay[0].name,name(moment),'the newest always stays');
  assert.ok(stay.length<=14);
 }
 // The last night is Wednesday, 31 December 2025. Its month, week and day are one backup; night 364 % 9 is 4, so the
 // newest is the 30th.
 assert.deepEqual(backupsIn(store).map(({moment})=>moment.toISOString().slice(0,10)),
  ['2025-12-30','2025-12-29','2025-12-28','2025-12-27','2025-12-26','2025-12-25','2025-12-24','2025-12-21','2025-12-14','2025-11-30','2025-10-31']);
});

test('two backups of one day leave the later one, and a run cut off while its backup was marked leaves one, not two', ()=>{
 const morning=Date.UTC(2026,5,3,3,30), noon=morning+9*3600000;
 const two=[snapshot(morning,'live:a'),snapshot(morning,'held:a','good'),snapshot(noon,'live:b'),snapshot(noon,'held:b','good')];
 assert.deepEqual(kept(backupsIn(two)).map(one=>one.name),['b']);
 assert.deepEqual(letGo(two,'one'),['live:a','held:a,good']);
 const twice=[snapshot(noon,'live:b'),snapshot(noon,'held:b'),snapshot(noon,'held:b','good','size:7')];
 assert.deepEqual(backupsIn(twice).map(({name,size})=>[name,size]),[['b',7]]);
 assert.deepEqual(letGo(twice,'one'),[]);
 // Another server's backups and the part it is sending this moment are not this install's to remove, whenever they were made.
 const theirs=[snapshot(noon+1000,'live:c'),snapshot(noon+1000,'held:c','good'),snapshot(noon+2000,'live:d')].map(one=>({...one,hostname:one.hostname.replace('one','two')}));
 assert.deepEqual(letGo([...two,...theirs,{id:'untagged',time:'2026-01-01T00:00:00Z'}],'one'),['live:a','held:a,good']);
});

test('a bucket is tried before anything is saved, and a wrong key, an address that does not answer and a full store each say so', {skip}, async t=>{
 const bucket=await bucketFor(t), machine=await machineFor(t,{empty:true,bucket});
 const before=machine.file('install/.env.install');
 const refusals=[
  [{key:'another-key'},/^The backup store refused the keys: they are wrong/m],
  [{secret:'another-secret'},/^The backup store refused the keys: they are wrong/m],
  [{address:'http://127.0.0.1:9/backups'},/^The backup store at http:\/\/127\.0\.0\.1:9\/backups does not answer\./m],
  [{address:'ftp://store/backups'},/^A store is a bucket/m],
  [{key:'a key"'},/^A bucket needs both keys/m],
  [{address:machine.install},/^The folder is inside the install/m],
  [{address:`${machine.at}/bin`},/holds other files: name an empty one/m]];
 for(const [given,says] of refusals) {
  const refused=await machine.name('',given);
  assert.equal(refused.status,1); assert.match(refused.stderr,says);
  assert.equal(machine.file('install/.env.install'),before,'nothing was saved');
 }
 bucket.mode('full');
 const full=await machine.name('',{},{GTMWORKS_BACKUP_STORE_WAIT:'5'});
 assert.equal(full.status,1); assert.match(full.stderr,/^The backup store is full\./m);
 assert.equal(machine.file('install/.env.install'),before);
 bucket.mode('');
 const named=await machine.name();
 assert.equal(named.status,0,named.said);
 const password=machine.setting('GTMWORKS_BACKUP_STORE_PASSWORD');
 assert.match(password,/^[0-9a-f]{64}$/);
 assert.equal(named.stdout.split(password).length,2,'the password is shown once');
 assert.match(named.stdout,/A new server needs all of them to bring the backups back/);
 assert.ok(!named.said.includes(secretKey) && !named.said.includes(accessKey));
 assert.equal(machine.setting('GTMWORKS_BACKUP_STORE'),bucket.address);
 // The one that is there is opened again by its password alone; a wrong one, or none, changes nothing.
 const other=await machineFor(t,{empty:true,bucket}), theirs=other.file('install/.env.install');
 const without=await other.name();
 assert.equal(without.status,1); assert.match(without.stderr,/already keeps backups at .*: run this again and give the password/);
 const wrong=await other.name('not-the-password');
 assert.equal(wrong.status,1); assert.match(wrong.stderr,/^The backup store does not open with this password\./m);
 assert.equal(other.file('install/.env.install'),theirs);
 const right=await other.name(password);
 assert.equal(right.status,0,right.said);
 assert.ok(!right.said.includes(password),'a password the person gave is not shown again');
 const off=await machine.run(['store','off']);
 assert.equal(off.status,0,off.said); assert.match(off.stdout,/Nothing was removed from/);
 assert.equal(machine.file('install/.env.install'),before,'the settings are as they were');
 assert.equal((await other.run(['store','list'])).stdout,'The store holds no backup yet.\n','the store is still there');
});

test('a backup that a wrong key or password, an address that does not answer, a missing disk or a full store fails names the last good one, which stays', {skip}, async t=>{
 const machine=await machineFor(t);
 diskFor(t,machine,'70m');
 assert.equal((await machine.name()).status,0);
 const good=await machine.run(['backup']);
 assert.equal(good.status,0,good.said);
 const [,last]=/^Backup: (\S+)$/m.exec(good.stdout);
 const settings=machine.file('install/.env.install');
 await within(machine,'head -c 40000000 /dev/urandom > files/tenant/more.bin');
 const bucket=await bucketFor(t), at=(address,key,secret)=>()=>machine.write('install/.env.install',settings.replace(/^GTMWORKS_BACKUP_STORE.*\n/gm,'')
  +`GTMWORKS_BACKUP_STORE=${address}\nGTMWORKS_BACKUP_STORE_KEY=${key}\nGTMWORKS_BACKUP_STORE_SECRET=${secret}\nGTMWORKS_BACKUP_STORE_PASSWORD=x\n`);
 const failures=[
  [at(bucket.address,'another-key',secretKey),/^The backup store refused the keys: they are wrong/m],
  [at('http://127.0.0.1:9/backups',accessKey,secretKey),/^The backup store at http:\/\/127\.0\.0\.1:9\/backups does not answer\./m],
  [()=>{},/^The backup store is full\./m],
  [()=>machine.write('install/.env.install',settings.replace(/(STORE_PASSWORD)=.*/,'$1=another')),/^The backup store does not open with this password\./m],
  [()=>machine.write('install/.env.install',settings.replace(/(BACKUP_STORE)=.*/,'$1=/nowhere/backups')),/^The folder \/nowhere\/backups is not there: is its disk mounted\?/m]];
 for(const [breaks,says] of failures) {
  breaks(); machine.write('commands','');
  const failed=await machine.run(['backup'],{env:{GTMWORKS_BACKUP_STORE_WAIT:'5'}});
  assert.equal(failed.status,1); assert.match(failed.stderr,says);
  assert.match(failed.stderr,new RegExp(`The last good one there is ${last}\\.`));
  assert.doesNotMatch(machine.file('commands'),/restic\\? forget/,'nothing is let go after a failed backup');
  machine.write('install/.env.install',settings);
 }
 const list=await machine.run(['store','list']);
 assert.deepEqual(list.stdout.trim().split('\n').map(line=>line.split(' ')[0]),[last]);
});
