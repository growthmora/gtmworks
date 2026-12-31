import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, statSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { getText, repo, hex, mainHex, ref, addonRef, machine, ok, holdLock } from './get-machine.mjs';

// The updater's own runs (scripts/get.sh, #443), on the machine of tests/get-machine.mjs: how it is started, what a request or a
// newer version makes it do, and the quiet hour an automatic update waits for.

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
 assert.match(m.gtmworks(['status']).stdout,/^Updater: not installed, so there is no nightly backup either \(run gtmworks install\)$/m);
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
 assert.match(getText,/flock -n 7 \|\| return 0\n(  #.*\n)+  run_installer disks > "\$dir\/\.gtmworks-disks\.log" 2>&1 \|\| true\n  if restore_again; then return 0; fi\n(  #.*\n)+  addon_requests\n(  #.*\n)+  \( flock -n 9 \|\| exit 0; \( check_project_owner \) > \/dev\/null 2>&1 \|\| exit 0; drop_gone_addons \) 9>> "\$update_lock"\n(  #.*\n)+  if \[ -f "\$dir\/\.gtmworks-pulled-new" \]; then\n    \( flock -n 9 \|\| exit 0; \( check_project_owner \) > \/dev\/null 2>&1 \|\| exit 0\n      run_installer images > "\$dir\/\.gtmworks-images\.log" 2>&1 \|\| true \) 9>> "\$update_lock"\n  fi\n(  #.*\n)+  \( flock -n 9 \|\| exit 0; publish_generation_pending \) 9>> "\$update_lock"\n(  #.*\n)+  \( flock -n 9 \|\| exit 0; warm_recover_route \) 9>> "\$update_lock"\n(  #.*\n)+  switched=0\n  \( flock -n 9 \|\| exit 0; switch_tick \) 9>> "\$update_lock" \|\| switched=\$\?\n  # No database/);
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
test('an update a person starts as Update now begins is no failed update, and Update now runs after it', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=requested used=');
 m.clearUpdates();
 // The lock is free when the updater looks, and a person's own run holds it by the time the updater's update starts.
 const lock=join(m.home,'.local/state/gtmworks/update.lock'), held=join(m.root,'held');
 const run=m.gtmworks(['updater'],{extra:{AT_UPDATING:`flock '${lock}' sh -c "touch '${held}'; sleep 3" > /dev/null 2>&1 & while [ ! -f '${held}' ]; do sleep 0.05; done`}});
 ok(run);
 assert.deepEqual(m.outcomes(),[],'nothing failed');
 assert.equal(m.row(),'button=t auto=f state=requested used=');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'and nothing is held back for an hour');
});

// The window kept "The update failed", and the version from before it, for good: only another Update now wrote the row.
test('an update that failed is no longer told once a person has updated or repaired the install by hand', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 for(const args of [['update','--version','v1.3.0'],['install']]) {
  m.setRow('button=t auto=f state=failed used=');
  ok(m.gtmworks(args),args[0]);
  assert.equal(m.row(),'button=t auto=f state=idle used=',args[0]);
 }
 // A request someone made meanwhile stays, and a run that fails changes nothing the row says.
 m.setRow('button=t auto=f state=requested used=');
 ok(m.gtmworks(['install']));
 assert.equal(m.row(),'button=t auto=f state=requested used=');
 m.setRow('button=t auto=f state=failed used=');
 assert.notEqual(m.gtmworks(['update','--version','v1.10.0'],{extra:{FAIL_REF:ref('v1.10.0')}}).status,0);
 assert.equal(m.row(),'button=t auto=f state=failed used=');
});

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

// The clock was ahead when these were written, as a machine's may be before it has asked the time: the pause of an hour and
// the quiet hour once lasted until that day.
test('a moment written while the clock was ahead holds no automatic update', t => {
 const m=machine(t),year=365*86400;
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=t state=idle used=');
 m.freeze();
 for(const name of ['.gtmworks-busy-at','.gtmworks-auto-failed','.gtmworks-auto-due']) writeFileSync(join(m.dir,name),`${m.now()+year}\n`);
 ok(m.gtmworks(['updater']));
 assert.equal(Number(m.file('.gtmworks-busy-at')),m.now(),'the quiet hour begins now');
 assert.equal(Number(m.file('.gtmworks-auto-due')),m.now());
 m.tick(3600);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(m.updates().at(-1),'updated v1.10.0');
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

// #5766: only a terminal said that the disk is nearly full or that the updater does not run. Each run of it says that it
// runs, and what is left of a disk that is short, for the install owner's updates window.
test('each run of the updater says that it ran, with what is left of a disk that is short', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const df=(/** @type {number} */ megabytes)=>writeFileSync(join(m.root,'bin/df'),`#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 ${megabytes*1024} 99%% /\\n"\n`,{mode:0o755});
 for(const megabytes of [9000,3071,1450,40]) { df(megabytes); ok(m.gtmworks(['updater'])); }
 assert.deepEqual(m.ran(),['','3000','1400','0'],'nothing of a disk with room, else what is left in steps of 100 MB');
 // A database that does not answer, or one from before the columns, holds nothing else up.
 assert.match(getText,/updates ran "[^\n]*" > \/dev\/null 2>&1 \|\| true\n/);
 assert.equal(m.gtmworks(['updater'],{extra:{UPDATES_MISSING:'1'}}).status,0);
});
