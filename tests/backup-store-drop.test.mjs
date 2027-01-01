import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { machineFor, skip } from './backup-store-machine.mjs';

// An update that drops tables, on an install whose backups go to a store (#5819, ADR 0036 item 6): the whole install is
// backed up there and checked in that same run, or no migration runs.

test('tables are dropped only once the store took the backup of this run and it passed its check', {skip}, async t=>{
 const machine=await machineFor(t);
 assert.equal((await machine.name()).status,0);
 mkdirSync(join(machine.install,'supabase/migrations'),{recursive:true});
 writeFileSync(join(machine.install,'supabase/migrations/20990101000001_old_tables_cutover.sql'),'-- drops tables\ndrop table public.old_board;\n');
 writeFileSync(join(machine.install,'supabase/migrations/20990101000000_old_tables.sql'),'select 1;\n');
 // The rest of an update whose files are in place already, as the installer that downloaded them starts it.
 const update=()=>machine.shell('mkdir -p .install-lock/previous-engine; exec 9> .install.lock; flock 9; GTMWORKS_UPDATE_DOWNLOADED=1 exec sh scripts/install.sh update main',
  {env:{GTMWORKS_IMAGE_PREBUILT:'true',GTMWORKS_ENGINE_WAIT:'2',GTMWORKS_BACKUP_STORE_WAIT:'5'}});
 // A good backup there from before is not this run's.
 const before=await machine.run(['backup']);
 assert.equal(before.status,0,before.said);
 // Every file is cut short, which the check of the structure sees: it reads back only a seventh of them, another each day.
 const faults=[['the store gone','mv /machine/store /machine/away','--host "held-$STORE_ID"','mv /machine/away /machine/store'],
  ['its data damaged before the check','cp -a /machine/store /machine/whole; find /machine/store/data -type f | while read -r one; do chmod 600 "$one"; truncate -s -1 "$one"; done','restic check','rm -rf /machine/store; mv /machine/whole /machine/store']];
 for(const [what,breaks,step,mends] of faults) {
  machine.write('at-step',`${step}\n${breaks}`);
  const stopped=await update();
  assert.equal(stopped.status,1,`${what}: ${stopped.said}`);
  assert.match(stopped.stdout,/^This update drops tables \(20990101000001_old_tables_cutover\.sql\)/m);
  assert.match(stopped.stderr,/^The backup to the store failed, so nothing was migrated or dropped: the release you run keeps serving\.$/m,`${what}: ${stopped.said}`);
  assert.doesNotMatch(stopped.stdout,/^Backup: /m);
  assert.equal(machine.file('migrated'),'',`${what}: no migration ran`);
  assert.equal(machine.file('paused'),'','nothing stays held');
  await machine.within(mends);
 }
 const went=await update();
 const [,name]=/^The backup passed its check\.\n(?:.*\n)*?Backup: (gtmworks-\S+)$/m.exec(went.stdout) || [];
 assert.ok(name && !before.stdout.includes(name),went.said);
 assert.match(machine.file('install/.gtmworks-store-backup'),new RegExp(`^${name} `));
 assert.match(machine.file('migrated'),/Applying migration: 20990101000000_old_tables\.sql/);
 assert.equal(machine.file('install/backups'),'');
});
