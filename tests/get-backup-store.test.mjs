import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { machine, ok } from './get-machine.mjs';

// The host command over a backup store (#5818, ADR 0116): naming one, the nightly backup into it, and restoring by name.
// What the installer does there is proved in tests/backup-store.test.mjs and its neighbours.

const one='gtmworks-20261223T030000Z-9', store='https://s3.example.com/backups';
function installed(t,named=true) {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 if(named) ok(m.gtmworks(['backup-store'],{input:`${store}\nkey\nsecret\n\n`}));
 m.clear();
 return m;
}
// What the installer was asked, without the release that did it.
const asked=m=>m.installer().map(line=>line.replace(/^\S+ /,'').trim());
const archives=m=>existsSync(join(m.dir,'backups'))?readdirSync(join(m.dir,'backups')):[];

test('gtmworks backup-store passes the answers to the installer, backups go there, and off brings the archives back', t => {
 const m=installed(t);
 assert.match(m.file('.env.install'),/^GTMWORKS_BACKUP_STORE=https:\/\/s3\.example\.com\/backups$/m);
 ok(m.gtmworks(['backup'],{extra:{BACKUP_NAME:`${one}.tgz`}}));
 assert.deepEqual(asked(m),['backup'],'no folder is named, so the installer sends it to the store');
 assert.deepEqual(archives(m),[],'no archive is left on this server');
 ok(m.gtmworks(['backup','elsewhere'],{extra:{BACKUP_NAME:'gtmworks-20261223T040000Z-9.tgz'}}));
 assert.ok(asked(m).some(line=>/^backup .*elsewhere$/.test(line)),'a folder a person names still takes an archive');
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/^Backups go to https:\/\/s3\.example\.com\/backups: gtmworks backups lists them\.$/m);
 assert.match(status.stdout,/^The newest full backup was made .*ago\.$/m);
 const listed=m.gtmworks(['backups'],{extra:{STORE_LISTS:`${one}  2026-12-23 03:00 UTC  48 MB  v1.2.3`}});
 ok(listed);
 assert.equal(listed.stdout,`In ${store}:\n${one}  2026-12-23 03:00 UTC  48 MB  v1.2.3\n`);
 ok(m.gtmworks(['backup-store','off']));
 assert.doesNotMatch(m.file('.env.install'),/BACKUP_STORE/);
 ok(m.gtmworks(['backup'],{extra:{BACKUP_NAME:`${one}.tgz`}}));
 assert.deepEqual(archives(m),[`${one}.tgz`]);
 assert.match(m.gtmworks(['backups']).stdout,/^On this server, in .*:\ngtmworks-20261223T030000Z-9\.tgz  /);
 for(const wrong of [['backup-store','on'],['backups','now']]) assert.notEqual(m.gtmworks(wrong).status,0,wrong.join(' '));
});

test('the nightly backup goes to the store, and one that fails names the last good one there', t => {
 const m=installed(t);
 rmSync(join(m.dir,'.gtmworks-nightly-backup'));
 m.setRow('button=t auto=f state=idle used=');
 m.freeze(Date.UTC(2026,11,23,2,59)/1000);
 const updater=(extra={})=>{ m.clear(); m.clearUpdates(); return m.gtmworks(['updater'],{extra:{TZ:'UTC',BACKUP_NAME:`${one}.tgz`,...extra}}); };
 ok(updater());
 assert.deepEqual(m.steps(),[],'an install that just began waits for the night');
 m.tick(60);
 ok(updater());
 assert.deepEqual(m.steps(),['backup']);
 assert.ok(m.installer().includes('never stops'),'it stops no Agent');
 assert.deepEqual(archives(m),[]);
 assert.equal(m.file('.gtmworks-store-backup').split(' ')[0],one);
 m.tick(24*3600);
 ok(updater({BACKUP_FAILS:'1'}));
 assert.ok(m.updates().includes('backup-failed 20261223T030000Z'),m.updates().join());
 assert.match(m.gtmworks(['status']).stdout,new RegExp(`The last good full backup: ${one}\\.`));
});

test('gtmworks restore takes a name of the store, for an empty install or with a version, and keeps no copy once it is over', t => {
 const m=installed(t), fetched=join(m.dir,`backups/from-store-${one}.tgz`);
 ok(m.gtmworks(['restore',one]));
 assert.deepEqual(asked(m),[`store fetch ${one} ${fetched} empty`,`restore ${fetched}`]);
 assert.equal(existsSync(fetched),false);
 m.clear();
 ok(m.gtmworks(['restore',one,'--version','v1.2.3','--yes'],{extra:{BACKUP_NAME:'gtmworks-20261224T030000Z-9.tgz'}}));
 // One made on another release than the one it goes to is an archive here first; one of that very release goes back in
 // place (tests/get-store-update.test.mjs).
 assert.deepEqual(asked(m).slice(0,2),[`store check ${one}`,`store fetch ${one} ${fetched}`],'an install that holds data may be replaced with a version');
 assert.ok(asked(m).includes(`restore ${fetched}`));
 assert.equal(existsSync(fetched),false);
 // One that stops in the middle keeps the archive, which is what finishes it.
 m.clear();
 const cut=m.gtmworks(['restore',one,'--version','v1.2.3','--yes','--no-backup'],{extra:{RESTORE_FAILS:'1'}});
 assert.notEqual(cut.status,0);
 assert.ok(existsSync(fetched));
 m.freeze(m.now()+7200); m.clear();
 ok(m.gtmworks(['updater']));
 assert.ok(asked(m).includes(`restore ${fetched}`),asked(m).join());
 assert.equal(existsSync(fetched),false,'and it goes once the updater finished the restore');
});

test('a name the store does not hold, or an install without a store, restores nothing', t => {
 const m=installed(t);
 const lost=m.gtmworks(['restore',one],{extra:{STORE_FAILS:'1'}});
 assert.notEqual(lost.status,0); assert.match(lost.stderr,/holds no backup named/);
 assert.ok(!asked(m).some(line=>line.startsWith('restore')));
 const none=installed(t,false), refused=none.gtmworks(['restore',one]);
 assert.notEqual(refused.status,0); assert.match(refused.stderr,/names no backup store\. Name the store it is in first: gtmworks backup-store\. Nothing was changed\./);
 // What a cut-off download left goes a day later, with the next backup.
 ok(m.gtmworks(['backup','aside'],{extra:{BACKUP_NAME:'gtmworks-x.tgz'}}));
 const part=join(m.dir,`backups/from-store-${one}.tgz.part`);
 none.spawnIn(['sh','-c',`mkdir -p "${join(m.dir,'backups')}"; : > "${part}"; touch -d "2 days ago" "${part}"`]);
 ok(m.gtmworks(['backup'],{extra:{BACKUP_NAME:`${one}.tgz`}}));
 assert.equal(existsSync(part),false);
});
