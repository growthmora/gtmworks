import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asItIs, bucketFor, machineFor, skip, within } from './backup-store-machine.mjs';

// Going back to a backup in the store, over the data that is there (#5819, ADR 0116): only what differs is downloaded, and
// a restore that stops in the middle is finished by the same command.

// What starts the install again is a stand-in here, so nothing is worth waiting for.
const quick={env:{GTMWORKS_ENGINE_WAIT:'2',GTMWORKS_BACKUP_STORE_WAIT:'5'}};
const name=said=>/^Backup: (\S+)$/m.exec(said)[1];
// What a new version did before it stopped: a row, a table, files that came, went, changed kind or owner, a link out.
const changes=`
 printf 'a newer row' > database/base/16384; rm database/base/16385; printf new > database/base/17000; printf 1 > database/postmaster.pid
 printf 'changed upload' > files/tenant/upload.png; rm files/tenant/removed.png; mkdir files/tenant/removed.png; printf x > files/tenant/removed.png/inside; printf new > "files/tenant/two
lines"
 printf 'the team says otherwise' > gtmworks-install_hermes/agents/SOUL.md; chmod 644 gtmworks-install_hermes/agents/SOUL.md; chown 0:0 gtmworks-install_hermes/agents
 printf 'changed bytes' | dd of=files/tenant/film-3.bin bs=1 seek=9000000 conv=notrunc 2> /dev/null
 rm -r "gtmworks-work-second/ag-second/to be continued.."; printf 'a file' > "gtmworks-work-second/ag-second/to be continued.."
 printf 'its own' > gtmworks-work-first/co-first/apart; mv gtmworks-work-first/co-first/apart gtmworks-work-first/co-first/brief-again.md
 ln -s /machine/install gtmworks-work-first/co-first/out; mkdir gtmworks-work-first/co-first/later; printf later > gtmworks-work-first/co-first/later/note.md
`;

test('going back brings the backup back over what is there, and downloads only what differs', {skip}, async t=>{
 const bucket=await bucketFor(t), machine=await machineFor(t,{bucket});
 assert.equal((await machine.name()).status,0);
 // The held part differs from the live one in a file, one that went and one that came.
 machine.write('at-hold',`printf 'at the hold' > files/tenant/upload.png; rm gtmworks-work-first/co-first/removed.md; printf came > gtmworks-work-first/co-first/came.md`);
 const made=await machine.run(['backup']);
 assert.equal(made.status,0,made.said);
 const moment=await asItIs(machine);
 await within(machine,changes);
 const checked=await machine.run(['store','check',name(made.stdout)]);
 assert.equal(checked.status,0,checked.said);
 assert.match(checked.stdout,/^Release: $/m,'a source install names no release');
 const read=bucket.read();
 const back=await machine.run(['restore',name(made.stdout),'in-place'],quick);
 // The data is back; what starts it after is the installer's own, proved on real containers (the install area backup-store).
 assert.equal(machine.file('install/.install-restoring'),'restored\n',back.said);
 assert.deepEqual(await asItIs(machine),moment);
 // restic counts a file it wrote whole: the film of 16 MB with a few other bytes. The bucket gave the piece that differs,
 // which each store cuts at places of its own: up to 8 MB, and so always less than that one film. The share of a whole
 // backup is measured on a larger install (the install area `updater`).
 assert.match(back.stdout,/^The live part: Restored .*, skipped .*\nWhat changed while it was read: Restored /m);
 t.diagnostic(`${bucket.read()-read} bytes read of 48 MB`);
 assert.ok(bucket.read()-read<16e6,`${bucket.read()-read} bytes`);
});

test('a store that is gone in the middle of going back leaves nothing that starts, and the same command finishes it', {skip}, async t=>{
 const machine=await machineFor(t);
 assert.equal((await machine.name()).status,0);
 const made=await machine.run(['backup']);
 assert.equal(made.status,0,made.said);
 const moment=await asItIs(machine), one=name(made.stdout), back=()=>machine.run(['restore',one,'in-place'],quick);
 await within(machine,changes);
 const changed=await asItIs(machine), lost='mv /machine/store/data /machine/store/away', found='mv store/away store/data';
 // Before it began: the check finds the store gone, and nothing was touched.
 await within(machine,'mv /machine/store /machine/elsewhere');
 const none=await back();
 assert.equal(none.status,1); assert.match(none.stderr,/is not there: is its disk mounted\?/);
 assert.equal(machine.file('install/.install-restoring'),'');
 assert.deepEqual(await asItIs(machine),changed);
 await within(machine,'mv /machine/elsewhere /machine/store');
 // In the middle, once the first files are cleared, and then the server itself, at the second part.
 machine.write('at-step',`restore --no-lock --tag "live:$STORE_NAME" latest --target /\n${lost}`);
 const middle=await back();
 assert.equal(middle.status,1); assert.match(middle.stderr,/no such file or directory|damaged or gone/);
 const unfinished=async()=>{
  assert.equal(machine.file('install/.install-restoring'),`${one}\n`);
  for(const step of [['install'],['backup']]) { const refused=await machine.run(step); assert.equal(refused.status,1); assert.match(refused.stderr,new RegExp(`A restore of ${one} stopped in the middle, and only a part of its data is back\\.`)); }
 };
 await unfinished();
 assert.doesNotMatch(machine.file('unknown'),/ up -d|^docker start/m,'and nothing was started');
 await within(machine,`cd /machine; ${found}`);
 machine.write('cut','restore --no-lock --tag "live:$STORE_NAME" latest --target /\n\n\n');
 assert.equal((await back()).signal,'SIGKILL');
 await unfinished();
 const last=await back();
 assert.equal(machine.file('install/.install-restoring'),'restored\n',last.said);
 assert.deepEqual(await asItIs(machine),moment);
});
