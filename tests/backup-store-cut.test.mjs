import { test } from 'node:test';
import assert from 'node:assert/strict';
import { byHand, bucketFor, machineFor, removing, skip } from './backup-store-machine.mjs';

// What a run that was cut off leaves in the backup store, and what a restore refuses of a backup there (#5818, ADR 0116).

// A list that failed is not an empty store: it ends the test with what the command said (#5902).
const listed=async machine=>{
 const list=await machine.run(['store','list']);
 assert.equal(list.status,0,`store list: ${list.said}`);
 return list.stdout.trim().split('\n').map(line=>line.split(' ')[0]).filter(name=>name!=='The');
};

test('a run ended by force in any stage holds nothing, is not listed, and what it sent is not sent again', {skip}, async t=>{
 const bucket=await bucketFor(t), machine=await machineFor(t,{bucket});
 assert.equal((await machine.name()).status,0);
 // Each stage by what its helper runs; the first is cut while the bucket takes the data, two objects of it in, and the
 // last while the bucket no longer answers, so it is never done before it is cut.
 const stages=[['the live part','BACKUP_PASS=store',2],['the hold','BACKUP_PASS=held'],['the held part','--host "held-$STORE_ID"'],
  ['its lists','restic ls --json --no-lock --tag "held:'],['the check','restic check'],['its mark','restic tag','','down']];
 bucket.mode('slow');
 for(const [stage,runs,objects='',behaves=''] of stages) {
  machine.write('cut',`${runs}\n${objects}\n${behaves}\n`);
  const cut=await machine.run(['backup']);
  assert.equal(cut.signal,'SIGKILL',`${stage}: ${cut.said}`);
  assert.equal(machine.file('paused')!=='',stage==='the hold','only the hold holds anything');
  bucket.mode('');
  // The updater's look each minute runs the installer, which lets what is held run again before anything else.
  await machine.run(['disks']);
  assert.equal(machine.file('paused'),'',`nothing stays held after ${stage}`);
 }
 assert.deepEqual(await listed(machine),[]);
 const whole=await machine.run(['backup']);
 assert.equal(whole.status,0,whole.said);
 const [,name]=/^Backup: (\S+)$/m.exec(whole.stdout);
 assert.deepEqual(await listed(machine),[name],'and nothing of the runs that were cut is listed');
 // Cut while the store itself is cleaned, with its own lock on it: that backup is whole already, and the next is not stopped.
 machine.write('cut','restic forget $STORE_GONE\n2\n');
 const cleaning=await machine.run(['backup']);
 assert.equal(cleaning.signal,'SIGKILL',cleaning.said);
 const after=await listed(machine);
 assert.equal(after[0],/gtmworks-\S+/.exec(machine.file('install/.gtmworks-store-backup'))[0]);
 const next=await machine.run(['backup']);
 assert.equal(next.status,0,next.said);
 assert.deepEqual(await listed(machine),[/^Backup: (\S+)$/m.exec(next.stdout)[1]]);
 assert.ok(bucket.sent()<48e6*1.05,`the data was sent once: ${bucket.sent()} bytes`);
});

test('a helper Docker is still removing is waited for, and the next run takes its name and its volume', {skip}, async t=>{
 const machine=await machineFor(t);
 assert.equal((await machine.name()).status,0);
 await removing(machine,2);
 const list=await machine.run(['store','list']);
 assert.equal(list.status,0,list.said);
 assert.equal(machine.file('removing'),'','it was asked again until the removal was done');
 await removing(machine,2);
 const made=await machine.run(['backup']);
 assert.equal(made.status,0,made.said);
});

test('a backup in the store that cannot be restored is refused as an archive is, before anything changes', {skip}, async t=>{
 const machine=await machineFor(t);
 assert.equal((await machine.name()).status,0);
 const made=await machine.run(['backup']);
 assert.equal(made.status,0,made.said);
 const [,name]=/^Backup: (\S+)$/m.exec(made.stdout);
 // The same backup under another name, its held part changed first; its live part goes from name to name.
 const other=(index,held,lost)=>`
  mkdir -p /made && cd /made && restic restore --tag "held:${name}" latest --target . > /dev/null
  ${held}
  restic backup --quiet --tag "held:other-${index}" --tag good --tag size:1 data entries
  ${lost?'':`restic tag --quiet --host "$(restic snapshots --json | sed 's/.*"hostname":"\\(live-[0-9a-f]*\\)".*/\\1/')" --set "live:other-${index}"`}`;
 const refusals=[
  ['a symbolic link','ln -s /etc data/work-link; mkdir -p data/work/first; ln -s /etc data/work/first/link; rm data/work-link; echo work/first/link >> entries',/^Unsafe backup path\. The first refused entry: l.*work\/first\/link/m],
  ['a link its list does not name','mkdir -p data/work/first; ln -s /etc data/work/first/link',/^Unsafe backup path\. The first refused entry: /m],
  ['an entry nobody knows','mkdir -p data/opt/other; echo x > data/opt/other/file; printf "opt\\nopt/other\\nopt/other/file\\n" >> entries',/^Unrecognised backup\./m],
  ['a path outside','printf "../etc/passwd\\n" >> entries',/^A part of this backup is missing from the store\. The first missing entry: \.\.\/etc\/passwd/m],
  ['a missing Engine','printf "first\\nsecond\\nthird\\n" > data/engines.list',/^The backup does not hold an Engine for every Company\./m],
  ['a missing key','rm data/.engines/second/.env; sed -i "\\#^.engines/second/.env\\$#d" entries',/^The backup does not hold an Engine for every Company\./m],
  ['a missing part of its list','sed -i "\\#^var/lib/storage\\$#d" entries',/^Incomplete backup\./m],
  ['a missing file','echo work/first/lost.md >> entries',/^A part of this backup is missing from the store\. The first missing entry: work\/first\/lost\.md/m],
  ['a missing live part','true',/is not whole: a part of it is missing from the store/,true],
 ];
 const before=machine.file('install/.env.install');
 let index=0;
 for(const [what,held,says,lost] of refusals) {
  await byHand(machine,other(index+1,held,lost));
  const refused=await machine.run(['store','fetch',`other-${++index}`,'backups/one.tgz']);
  assert.equal(refused.status,1,what); assert.match(refused.stderr,says,what);
  assert.match(refused.stderr,/^Nothing was restored or changed\.$/m);
  assert.equal(machine.file('install/backups/one.tgz'),'');
 }
 assert.equal(machine.file('install/.env.install'),before);
 // One byte of the stored data changed on the store's disk.
 await byHand(machine,`restic tag --quiet --host "$(restic snapshots --json | sed 's/.*"hostname":"\\(live-[0-9a-f]*\\)".*/\\1/')" --set "live:${name}"; pack=$(find /store/data -type f -size +1000k | head -n 1); chmod 600 "$pack"; printf XXXXXXXX | dd of="$pack" bs=1 seek=5000 conv=notrunc 2> /dev/null`);
 const damaged=await machine.run(['store','fetch',name,'backups/one.tgz']);
 assert.equal(damaged.status,1,damaged.said); assert.match(damaged.stderr,/^Data in the backup store is damaged or gone\./m);
 assert.equal(machine.file('install/backups/one.tgz'),'');
});
