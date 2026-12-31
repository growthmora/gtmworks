import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { accessKey, secretKey } from './s3-store.mjs';
import { asItIs, bucketFor, engineDatabase, inArchive, machineFor, skip, within } from './backup-store-machine.mjs';

// A backup in the store is the install at the moment it was held (#5818, ADR 0116), whatever changed while the store was
// written and whatever the store did meanwhile.

const events=machine=>machine.file('events').trim().split('\n').map(line=>{ const [at,what,which]=line.split(' '); return {at:Number(at),what,which}; });
/** From the first pause to the last release, in milliseconds; nothing of the store ran in between. */
function held(machine) {
 const all=events(machine), first=all.findIndex(({what})=>what==='pause'), last=all.findLastIndex(({what})=>what==='unpause');
 assert.equal(all.filter(({what})=>what==='pause').length,all.filter(({what})=>what==='unpause').length,'everything held runs again');
 assert.deepEqual(all.slice(first,last+1).filter(({what})=>what==='store'),[],'the network is never waited for while anything is held');
 return all[last].at-all[first].at;
}
const processed=said=>{ const [,read,unit]=/^Added to the repository: ([\d.]+) (\w+)/m.exec(said); return Number(read)*{B:1,KiB:1024,MiB:1048576}[unit]; };

// What an Agent, the database and a person change once the live part is read, the moment before the hold.
const changes=`
 printf 'a new row' > database/base/16384; rm database/base/16385; printf 'a new table' > database/base/16390; chown 101:102 database/base/16390; printf 1 > database/postmaster.pid
 printf 'changed upload' > files/tenant/upload.png; rm files/tenant/removed.png; printf 'new upload' > files/tenant/new.png
 printf 'the second team, later' > gtmworks-engine-second/profiles/MEMORY.md
 printf 'the brief, later' > gtmworks-work-first/co-first/brief.md; rm gtmworks-work-first/co-first/removed.md; mkdir gtmworks-work-first/co-first/new; printf new > gtmworks-work-first/co-first/new/note.md
 rm gtmworks-work-first/co-first/folder-later; mkdir gtmworks-work-first/co-first/folder-later; printf inside > gtmworks-work-first/co-first/folder-later/note.md
 ln -s ../../../etc gtmworks-work-second/ag-second/climbs
 node -e "const {DatabaseSync}=require('node:sqlite'); const db=new DatabaseSync('gtmworks-install_hermes/state.db'); db.exec(\\"pragma journal_mode=wal; insert into notes values('at the hold')\\"); process.kill(process.pid,'SIGKILL')" || true
`;

test('what changed until the hold is in the backup, a second one sends only what changed, and an empty server restores it from the address, the keys and the password', {skip}, async t=>{
 const bucket=await bucketFor(t), machine=await machineFor(t,{bucket});
 // Nothing was written in the last hour but what the test writes.
 await within(machine,'find . -type f -exec touch -d "2026-01-02 03:04:05" {} +; ln -s upload.png files/tenant/passing.png; sleep 1; rm files/tenant/passing.png');
 assert.equal((await machine.name()).status,0);
 const password=machine.setting('GTMWORKS_BACKUP_STORE_PASSWORD');
 const files=()=>readdirSync(machine.install,{recursive:true}).filter(name=>!name.startsWith('.install-lock')).sort(), before=files();
 machine.write('at-hold',changes); machine.write('inspect','');
 const first=await machine.run(['backup']);
 assert.equal(first.status,0,first.said);
 held(machine);
 const moment=await asItIs(machine);
 // On this server the backup kept what changed meanwhile, the settings and its own lists, and leaves nothing.
 const staged=machine.file('staged').trim().split('\n').map(line=>/^(\d+) (.*)$/.exec(line).slice(1));
 assert.ok(staged.every(([size])=>Number(size)<100000),'no file larger than what changed');
 assert.ok(!staged.some(([,name])=>name.includes('film-')),'what did not change is not copied to this server');
 assert.deepEqual(files().filter(name=>!before.includes(name)),['.gtmworks-store-backup']);
 // And before it begins it asks for no more than that, beside restic's own lists: the same run on a server with too little.
 const tight=await machine.run(['backup'],{env:{GTMWORKS_BACKUP_SPARE:'900000000'}});
 assert.equal(tight.status,1);
 const [,asked]=/what may change while it runs takes about (\d+) MB/.exec(tight.stderr);
 assert.ok(Number(asked)>=256 && Number(asked)<=260,asked);
 assert.match(tight.stderr,/The last good one there is gtmworks-/);
 // Neither the keys nor the password is in an argument, in what docker inspect shows, or in what the run says.
 for(const secret of [accessKey,secretKey,password]) for(const [where,text] of [['said',first.said],['an argument',machine.file('commands')],['docker inspect',machine.file('inspected')]])
  assert.ok(text.length>500 && !text.includes(secret),`a secret is in ${where}`);
 machine.clear('inspect');

 // The second backup: one small file changed.
 await within(machine,'printf "changed again" > gtmworks-work-second/ag-second/łódź.md');
 const later=await asItIs(machine), sent=bucket.sent();
 const second=await machine.run(['backup']);
 assert.equal(second.status,0,second.said);
 const summary=/^Files: +(\d+) new, +(\d+) changed, +(\d+) unmodified$/m;
 const [,added,changed,unread]=summary.exec(second.stdout).map(Number);
 // Read again: the ten files the first hold took as they changed, this one, the settings and the list of Engines.
 assert.ok(added+changed<=13 && unread>=12,'no content of an unchanged file is read: '+second.stdout);
 assert.ok(processed(second.stdout)<processed(first.stdout)*0.05,second.stdout);
 assert.ok(bucket.sent()-sent<sent*0.05,'and the bucket took less than a twentieth of the first');

 // A new server, with nothing but the address, the keys and the password.
 const fresh=await machineFor(t,{empty:true,bucket});
 const named=await fresh.name(password);
 assert.equal(named.status,0,named.said); assert.match(named.stdout,/The store holds backups; the newest is gtmworks-/);
 const list=(await fresh.run(['store','list'])).stdout.trim().split('\n');
 const [,one]=/^Backup: (\S+)$/m.exec(first.stdout), [,two]=/^Backup: (\S+)$/m.exec(second.stdout);
 // Both are of one day, so the later one stays.
 assert.equal(list.length,1); assert.match(list[0],new RegExp(`^${two}  \\d{4}-\\d\\d-\\d\\d \\d\\d:\\d\\d UTC  48 MB  a source install$`));
 assert.notEqual(one,two);
 const fetched=await fresh.run(['store','fetch',two,'backups/one.tgz','empty']);
 assert.equal(fetched.status,0,fetched.said);
 assert.deepEqual(await inArchive(fresh,'backups/one.tgz'),later);
 assert.deepEqual(later.filter(line=>!line.includes('łódź')),moment.filter(line=>!line.includes('łódź')),'only that file changed since the first');
 // It is an archive like any other from here, which the restore's own proof puts back (tests/install-backup.test.mjs, and
 // the install area backup-store on real Engines).
 assert.equal((await fresh.run(['check-restore','backups/one.tgz'])).stdout,'The backup can be restored.\n');
});

test('a store cut off at the moment of the hold holds nothing longer, and the backup goes on when it answers again', {skip}, async t=>{
 const bucket=await bucketFor(t), machine=await machineFor(t,{bucket});
 assert.equal((await machine.name()).status,0);
 const answering=await machine.run(['backup']);
 assert.equal(answering.status,0,answering.said);
 const usual=held(machine);
 machine.clear('events');
 machine.write('at-hold','printf down > /bucket/s3-mode');
 const cut=machine.run(['backup']);
 // Until the store was asked for the first thing after the cut, which it cannot answer, or the run is over.
 let over=false;
 void cut.then(()=>{ over=true; });
 while(!over && !existsSync(join(bucket.folder,'s3-cut'))) await new Promise(done=>setTimeout(done,50));
 assert.equal(over,false,'the run is still waiting for the store');
 assert.equal(machine.file('paused'),'','everything runs while the store still does not answer');
 // The hold is over before anything asks for the store again (held), so what a store does cannot lengthen it.
 t.diagnostic(`held ${held(machine)} ms, and ${usual} ms with a store that answers`);
 assert.equal((await engineDatabase(machine,"insert into notes values('after')")),'');
 bucket.mode('');
 const {status,said}=await cut;
 assert.equal(status,0,said);
});
