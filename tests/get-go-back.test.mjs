import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync, copyFileSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { installJob } from './install-job.mjs';
import { stampGet } from '../scripts/repository.mjs';
import { getScript, getText, repo, hex, mainHex, ref, addonRef, mainRef, mainSandboxRef, alpineRef, composeTemplate, machine, ok, holdLock, utc } from './get-machine.mjs';

// Main builds, another install folder, another owner, and going back with gtmworks restore (#51, #52), on the machine of
// tests/get-machine.mjs.

test('an update to a main build cut off before or between the swap of its two files is finished with that build', t => {
 for(const cut of ['docker-compose.install.yml','install.sh']) {
  const m=machine(t);
  ok(m.line(['--channel','main']));
  const newer=hex('9'), newest=hex('6');
  for(const build of [newer,newest]) writeFileSync(join(m.env.FIXTURE,'migrations',build),'001.sql\n002.sql\n003.sql\n004.sql\n');
  const newerRef=`ghcr.io/${repo}:main@sha256:${newer}`;
  m.clear();
  const stopped=m.gtmworks(['update'],{extra:{MAIN_HEX:newer,CUT_BEFORE:cut}});
  assert.equal(stopped.signal,'SIGKILL',`${cut}: ${stopped.stderr}`);
  assert.equal(m.file('.gtmworks-pending'),`main@sha256:${newer}\n`,cut);
  // Main has moved on again by the time the install is finished: it finishes the build the update was moving to.
  m.clear();
  const finished=m.gtmworks(['install'],{extra:{MAIN_HEX:newest}});
  ok(finished,cut);
  assert.deepEqual(m.installer(),[`${newer} `],cut);
  assert.equal(m.file('.install-release'),`${newerRef}\n`,cut);
  for(const file of ['install.sh','docker-compose.install.yml']) assert.match(m.file(file),new RegExp(newer),`${cut}: ${file}`);
  assert.equal(m.file('.gtmworks-version'),'main\n',cut);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pending'))||existsSync(join(m.dir,'.gtmworks-pending.d')),false,cut);
 }
});

test('an old folder whose data was removed is refused once another folder made the data anew, keys or not', t => {
 const m=machine(t);
 ok(m.line());
 const other=join(m.root,'other');
 // The first install removed with its data (down -v); another made in its own folder, then stopped with its data kept.
 rmSync(m.env.DB_FILE);
 ok(m.line(['--dir',other]));
 const before=['.env.install','install.sh','.install-release','.gtmworks-version'].map(name=>m.file(name));
 m.clear();
 const back=m.line();
 assert.equal(back.status,1);
 assert.match(back.stderr,new RegExp(`already holds gtmworks data \\(the volume gtmworks-install_database\\), made by the install in ${other}, and its keys are in that install's \\.env\\.install, not in ${m.dir}\\. .*--dir ${other}\\..*Nothing was changed\\.`));
 assert.equal(m.curl()+m.installer().join(''),'');
 assert.deepEqual(['.env.install','install.sh','.install-release','.gtmworks-version'].map(name=>m.file(name)),before);
 const update=m.spawnIn(['sh',join(m.dir,'gtmworks.sh'),'--command','--dir',m.dir,'update']);
 assert.equal(update.status,1);
 assert.match(update.stderr,/already holds gtmworks data/);
 // With its mark gone too it is still not the recorded maker.
 rmSync(join(m.dir,'.gtmworks-data'));
 assert.match(m.line().stderr,/made by the install in /);
 // The folder that made the data repairs, with its mark or, from before the mark, as the recorded maker.
 ok(m.line(['--dir',other]));
 rmSync(join(other,'.gtmworks-data'));
 ok(m.line(['--dir',other]));
 assert.ok(existsSync(join(other,'.gtmworks-data')),'a repair marks the data again');
});

test('a folder without the keys of the gtmworks data on this machine is refused, naming the folder that has them', t => {
 const m=machine(t);
 ok(m.line());
 const other=join(m.root,'other');
 m.clear();
 // The first install's containers are gone (compose down), its data volume is not.
 const refused=m.line(['--dir',other]);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,new RegExp(`already holds gtmworks data \\(the volume gtmworks-install_database\\), made by the install in ${m.dir}, .*run the line again with --dir ${m.dir}\\..*Nothing was changed\\.`));
 assert.equal(existsSync(other),false);
 assert.equal(m.curl()+m.installer().join(''),'');
 // Its own folder, keys gone, is refused too; once the data is removed, a new folder installs.
 rmSync(join(m.dir,'.env.install'));
 assert.match(m.line().stderr,/already holds gtmworks data .*not in /);
 rmSync(m.env.DB_FILE);
 ok(m.line(['--dir',other]));
 assert.equal(readFileSync(join(m.home,'.local/state/gtmworks/install-dir'),'utf8'),`${other}\n`);
});

test('a main install goes back to the exact main build it ran, by its digest and its kept files', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 const newer=hex('9'), migrating=hex('8');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 writeFileSync(join(m.env.FIXTURE,'migrations',migrating),'001.sql\n002.sql\n003.sql\n004.sql\n005.sql\n');
 // A newer main build with no new migration: the go-back is an update to the build before, by digest.
 m.clear();
 const updated=m.gtmworks(['update'],{extra:{MAIN_HEX:newer}});
 ok(updated);
 assert.equal(updated.stdout.trim().split('\n').at(-1),`To go back to main@sha256:${mainHex}: gtmworks update --version main@sha256:${mainHex}`);
 assert.equal(m.file(`.gtmworks-main/${mainHex}/install.sh`),readFileSync(join(m.env.FIXTURE,'template-install.sh'),'utf8').replaceAll('@REF@',mainRef).replaceAll('@SANDBOX@',mainSandboxRef).replaceAll('@ALPINE@',alpineRef));
 m.clear();
 // main has moved on (MAIN_HEX is still the newer build): the command goes back to the exact one before.
 ok(m.gtmworks(updated.stdout.trim().split('\n').at(-1).split(': gtmworks ')[1].split(' '),{extra:{MAIN_HEX:newer}}));
 assert.deepEqual(m.installer(),[`${newer} backup ${join(m.dir,'backups')}`,`${mainHex} update`]);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 // A newer main build that migrates: the go-back restores the backup with the build before, named by digest.
 m.clear();
 const takenAt=m.freeze();
 const migrated=m.gtmworks(['update'],{extra:{MAIN_HEX:migrating,TZ:'UTC'}});
 ok(migrated);
 const archive=join(m.dir,'backups/gtmworks-test.tgz');
 assert.equal(migrated.stdout.trim().split('\n').at(-1),`To go back to main@sha256:${mainHex}, with the data of the backup taken at ${utc(takenAt)}: gtmworks restore '${archive}' --version main@sha256:${mainHex}`);
 assert.doesNotMatch(migrated.stdout,/vX\.Y\.Z/);
 m.clear();
 ok(m.gtmworks(['restore',archive,'--version',`main@sha256:${mainHex}`,'--yes'],{extra:{MAIN_HEX:migrating}}));
 assert.deepEqual(m.installer().slice(1),[`${mainHex} `,`${mainHex} restore ${archive}`,`${mainHex} update`]);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 // A build whose files were not kept cannot be named.
 const unknown=m.gtmworks(['update','--version',`main@sha256:${hex('7')}`]);
 assert.equal(unknown.status,1);
 assert.match(unknown.stderr,/are not kept in .*Nothing was changed\./);
});

// #1222: the move to the organization is done (#1218), so an install on main pulls the repository's own image path and
// no other. Each build's time is a fixture file.
const built=(m,hexes)=>{ mkdirSync(join(m.env.FIXTURE,'built'),{recursive:true}); for(const [build,at] of Object.entries(hexes)) writeFileSync(join(m.env.FIXTURE,'built',build),`${at}\n`); };
const mainPulls=m=>m.docker().split('\n').filter(line=>/^pull \S+:main$/.test(line));

test('an install on main pulls the repository\'s own image path and no other, to install and to update', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 assert.deepEqual(mainPulls(m),[`pull ghcr.io/${repo}:main`]);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 built(m,{[mainHex]:'2026-12-01T10:00:00.5Z',[newer]:'2026-12-02T10:00:00Z'});
 m.clear();
 const updated=m.gtmworks(['update'],{extra:{MAIN_HEX:newer}});
 ok(updated);
 assert.deepEqual(mainPulls(m),[`pull ghcr.io/${repo}:main`]);
 assert.match(updated.stdout,new RegExp(`^Pulling the newest main build: ghcr\\.io/${repo}:main$`,'m'));
 assert.equal(m.file('.install-release'),`ghcr.io/${repo}:main@sha256:${newer}\n`);
});

test('an install made before the move, recorded under the owner it came from, updates from the repository\'s own path and never to an older build', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 // The install as a main build of the earlier owner left it: its record and its install script name that owner's path.
 const before=`ghcr.io/an-earlier-owner/gtmworks:main@sha256:${mainHex}`;
 writeFileSync(join(m.dir,'.install-release'),`${before}\n`);
 writeFileSync(join(m.dir,'install.sh'),m.file('install.sh').replace(/^release_image=.*$/m,`release_image=${before}`));
 const stale=hex('6'), newer=hex('9');
 for(const build of [stale,newer]) writeFileSync(join(m.env.FIXTURE,'migrations',build),'001.sql\n002.sql\n003.sql\n004.sql\n');
 built(m,{[stale]:'2026-11-30T23:59:59Z',[mainHex]:'2026-12-01T10:00:00Z',[newer]:'2026-12-03T09:00:00Z'});
 // The updater reports it as the main build it is, by its digest, whichever owner's path it was installed from.
 m.setRow('button=t auto=f state=requested used=');
 m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{MAIN_HEX:mainHex}}));
 assert.deepEqual(m.updates().at(-1),`current main@sha256:${mainHex}`);
 // An older build under the repository's own path is not installed over it.
 m.clear();
 const older=m.gtmworks(['update'],{extra:{MAIN_HEX:stale}});
 ok(older);
 assert.match(older.stdout,/is not newer than the one .* runs .*: nothing to update\./);
 assert.equal(m.file('.install-release'),`${before}\n`);
 assert.deepEqual(m.installer(),[],'nothing was backed up or installed');
 // A newer one is, from the repository's own path, the earlier owner's never read.
 m.clear();
 ok(m.gtmworks(['update'],{extra:{MAIN_HEX:newer}}));
 assert.deepEqual(mainPulls(m),[`pull ghcr.io/${repo}:main`]);
 assert.doesNotMatch(m.docker(),/^(pull|run)\b.*an-earlier-owner/m,'the earlier owner\'s path is pulled from nowhere');
 assert.equal(m.file('.install-release'),`ghcr.io/${repo}:main@sha256:${newer}\n`);
});

test('with its one place pointed at another owner, the installer, the updater and the files it installs name that owner', t => {
 const named={owner:'another-owner'};
 const m=machine(t);
 const stamped=join(m.root,'get.sh');
 writeFileSync(stamped,stampGet(getText,named));
 const extra={GET_SOURCE:stamped,PRESENT:'another-owner/gtmworks'};
 // The line it prints is the new owner's raw address.
 assert.ok(spawnSync('sh',[stamped,'--help'],{encoding:'utf8'}).stderr.includes('curl -fsSL https://raw.githubusercontent.com/another-owner/gtmworks/main/scripts/get.sh | sh'));
 // The updater on main reads that owner's path alone; the files it installs pin that image.
 ok(m.spawnIn(['sh',stamped,'--channel','main'],{extra}));
 assert.deepEqual(mainPulls(m),['pull ghcr.io/another-owner/gtmworks:main']);
 assert.equal(m.file('.install-release'),`ghcr.io/another-owner/gtmworks:main@sha256:${mainHex}\n`);
 assert.match(m.file('install.sh'),new RegExp(`^release_image=ghcr\\.io/another-owner/gtmworks:main@sha256:${mainHex}$`,'m'));
 assert.equal(m.file('gtmworks.sh'),readFileSync(stamped,'utf8'),'the command kept is the get.sh that names it');
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 ok(m.gtmworks(['update'],{extra:{...extra,MAIN_HEX:newer}}));
 assert.equal(m.file('.install-release'),`ghcr.io/another-owner/gtmworks:main@sha256:${newer}\n`);
 assert.doesNotMatch(m.docker(),new RegExp(repo),'the owner of lib/repository.json is named nowhere');
});

test('for a zsh user the PATH line goes in ~/.zshenv, made when missing, which every zsh reads', t => {
 const m=machine(t);
 ok(m.line([],{extra:{SHELL:'/usr/bin/zsh'}}));
 const pathLine='export PATH="$HOME/.local/bin:$PATH"';
 const count=name=>readFileSync(join(m.home,name),'utf8').split('\n').filter(line=>line===pathLine).length;
 assert.equal(count('.zshenv'),1);
 assert.equal(count('.profile'),1);
 ok(m.line([],{extra:{SHELL:'/usr/bin/zsh'}}));
 assert.equal(count('.zshenv'),1,'not added twice');
 // ZDOTDIR moves zsh's files; a bash user gets no zsh file.
 const dot=machine(t);
 mkdirSync(join(dot.home,'zdot'));
 ok(dot.line([],{extra:{SHELL:'/bin/zsh',ZDOTDIR:join(dot.home,'zdot')}}));
 assert.equal(readFileSync(join(dot.home,'zdot/.zshenv'),'utf8').includes(pathLine),true);
 const bash=machine(t);
 ok(bash.line([],{extra:{SHELL:'/bin/bash'}}));
 assert.equal(existsSync(join(bash.home,'.zshenv')),false);
});

test('a repair refuses a recorded release older than the data, and changes nothing', t => {
 const m=machine(t);
 ok(m.line());
 // The state a failed update left before: the data is v1.10.0's, the record names v1.2.3.
 writeFileSync(join(m.dir,'.gtmworks-version'),'v1.2.3\n');
 const before=['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name));
 m.clear();
 const refused=m.gtmworks(['install']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/gtmworks v1\.2\.3 is older than the data in .*\(002\.sql 003\.sql\)\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[]);
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name)),before);
});

test('an install with data and no recorded release: older is refused, another release is an update that backs up', t => {
 const m=machine(t);
 // A release installed by hand (#49): its files, its data, no .gtmworks-version.
 ok(m.line());
 rmSync(join(m.dir,'.gtmworks-version'));
 const before=['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name));
 m.clear();
 const older=m.line(['--version','v1.2.3']);
 assert.equal(older.status,1);
 assert.match(older.stderr,/gtmworks v1\.2\.3 is older than the data in .*\(002\.sql 003\.sql\)\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[]);
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.env.install'].map(name=>m.file(name)),before);
 assert.equal(m.file('.gtmworks-version'),'');
 // A first install that did not finish (no .install-release): older is refused there too.
 rmSync(join(m.dir,'.install-release'));
 const unfinished=m.line(['--version','v1.2.3']);
 assert.equal(unfinished.status,1);
 assert.match(unfinished.stderr,/is older than the data/);
 assert.deepEqual(m.installer(),[]);

 const old=machine(t);
 ok(old.line(['--version','v1.2.3']));
 rmSync(join(old.dir,'.gtmworks-version'));
 old.clear();
 // The latest release is an update: the running release's installer backs up, the new one updates.
 const moved=old.line();
 ok(moved);
 assert.deepEqual(old.installer(),[`${hex('a')} backup ${join(old.dir,'backups')}`,`${hex('c')} update`]);
 assert.match(moved.stdout,/^Backup: .*gtmworks-test\.tgz$/m);
 assert.equal(old.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(old.file('.install-release'),`${ref('v1.10.0')}\n`);
 // The release it runs, named, is a repair that records it.
 rmSync(join(old.dir,'.gtmworks-version'));
 old.clear();
 ok(old.line(['--version','v1.10.0']));
 assert.deepEqual(old.installer(),[`${hex('c')} `]);
 assert.equal(old.file('.gtmworks-version'),'v1.10.0\n');
});

test('a second install folder is refused while another folder runs gtmworks on this machine', t => {
 const m=machine(t);
 const other=join(m.root,'first-install');
 const refused=m.line(['--dir',join(m.root,'second')],{extra:{PROJECT_DIRS:other}});
 assert.equal(refused.status,1);
 assert.match(refused.stderr,new RegExp(`gtmworks already runs from ${other} on this machine.*Nothing was changed\\.`));
 assert.equal(existsSync(join(m.root,'second')),false);
 assert.equal(m.curl(),'');
 // The one thing a refusal leaves is the lock file the next update contends on.
 assert.deepEqual(readdirSync(m.home),['.local']);
 // Its own folder, and no other: a repair goes on.
 ok(m.line());
 m.clear();
 ok(m.line([],{extra:{PROJECT_DIRS:m.dir}}));
 // The Company commands and the sign-in are refused too, as `gtmworks backup` is (#378, C5): each names a folder, and
 // one machine runs one install.
 for(const args of [['update'],['backup'],['restore','x.tgz','--version','v1.2.3','--yes'],['company','add','--name','Acme','--owner','a@example.com'],['company','list'],['sign-in','claude','--company','Acme']]) {
  writeFileSync(join(m.work,'x.tgz'),'archive');
  m.clear();
  const taken=m.gtmworks(args,{extra:{PROJECT_DIRS:`${m.dir}\n${other}`}});
  assert.equal(taken.status,1,args.join(' '));
  assert.match(taken.stderr,/already runs from/,args.join(' '));
  assert.deepEqual(m.installer(),[],args.join(' '));
 }
});

test('--channel stable on a main install is a request to move, refused with the update that does it', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 m.clear();
 const refused=m.line(['--channel','stable']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/runs gtmworks main\. To move it to the latest stable release, run: gtmworks update --channel stable\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 // On a stable install it names the channel it is on: a repair.
 const stable=machine(t);
 ok(stable.line(['--version','v1.3.0']));
 stable.clear();
 ok(stable.line(['--channel','stable']));
 assert.deepEqual(stable.installer(),[`${hex('b')} `]);
});

test('the latest release is read from every page of GitHub Releases, not only the first 100', t => {
 const m=machine(t,{list:Array.from({length:100},(_,index)=>`v0.0.${index}`)});
 writeFileSync(join(m.env.FIXTURE,'releases-2.json'),JSON.stringify([{tag_name:'v1.10.0'},{tag_name:'v1.2.3'}]));
 const latest=m.line();
 ok(latest);
 assert.match(latest.stdout,/^Installing gtmworks v1\.10\.0 into /m);
 assert.deepEqual(m.curl().split('\n').filter(url=>/api\.github\.com/.test(url)),[1,2].map(page=>`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`));
});

test('a release GitHub marks prerelease is never the latest stable one, also when it has the highest version', t => {
 // v2.0.0 has the highest version of all, but GitHub marks it a prerelease: the rule of --exclude-pre-releases.
 const m=machine(t,{list:['v1.2.3','v1.10.0','v2.0.0'],prerelease:['v2.0.0']});
 const installed=m.line();
 ok(installed);
 assert.match(installed.stdout,/^Installing gtmworks v1\.10\.0 into /m);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 // An update does not jump to it either.
 const older=machine(t,{list:['v1.2.3','v1.10.0','v2.0.0'],prerelease:['v2.0.0']});
 ok(older.line(['--version','v1.2.3']));
 older.clear();
 const updated=older.gtmworks(['update']);
 ok(updated);
 assert.match(updated.stdout,/^gtmworks v1\.10\.0 is running: /m);
 // Prereleases alone: no stable release to install, and no guess at one.
 const none=machine(t,{list:['v2.0.0'],prerelease:['v2.0.0']});
 const refused=none.line();
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/No gtmworks release is published yet/);
 assert.equal(none.file('.gtmworks-version'),'');
 // A list written on one line, as a fixture folder may hold it, is read the same way.
 const oneLine=machine(t);
 writeFileSync(join(oneLine.env.FIXTURE,'releases.json'),JSON.stringify([{tag_name:'v1.2.3',prerelease:false},{tag_name:'v1.10.0',prerelease:false},{tag_name:'v2.0.0',prerelease:true}]));
 ok(oneLine.line());
 assert.equal(oneLine.file('.gtmworks-version'),'v1.10.0\n');
});

// The data volumes go only once every image the older release runs is on this machine: a registry that refused after that
// would leave no gtmworks at all.
test('a go-back whose images cannot all be downloaded changes nothing', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 ok(m.gtmworks(['backup']));
 const archive=join(m.dir,'backups/gtmworks-test.tgz');
 m.clear();
 const refused=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{PULL_FAILS:'Error response from daemon: toomanyrequests'}});
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/toomanyrequests\n.*Could not download every image gtmworks v1\.2\.3 runs, so nothing was changed: the reason is above\./s);
 assert.deepEqual(m.steps(),[],'no backup, install or restore ran');
 assert.doesNotMatch(m.docker(),/^(compose .* down|volume rm)\b/m);
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 const lines=m.docker().split('\n');
 const down=lines.findLastIndex(line=>/^compose .* down$/.test(line));
 assert.ok(lines.findLastIndex(line=>line.startsWith('pull '))<down,'every download comes before the install is taken down');
 assert.ok(lines.slice(0,down).some(line=>line===`pull ${m.env.ENGINE_REF}`),'the Engine\'s image among them');
});

// A fresh server is installed on the newest stable release, which may be older than the backup put on it: a restore that
// names no release once put a later release's database and Agents' data under it.
test('a restore with no --version refuses a backup a later release made, before anything changes', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const archive=join(m.root,'newer.tgz');
 writeFileSync(archive,'archive');
 m.clear();
 const refused=m.gtmworks(['restore',archive],{extra:{ARCHIVE_MIGRATIONS:'001.sql 999_later.sql'}});
 assert.equal(refused.status,1);
 assert.ok(refused.stderr.includes(`${archive} holds migrations that the release ${m.dir} runs does not carry (999_later.sql): a later release made it. Nothing was changed.`),refused.stderr);
 assert.match(refused.stderr,/gtmworks update, or gtmworks update --channel main/);
 assert.deepEqual(m.installer(),[],'the installer is never asked to restore');
 assert.doesNotMatch(m.docker(),/ (down|stop)( |$)|^volume rm /m);
 // The same backup goes in once the install runs a release that carries its migrations.
 ok(m.gtmworks(['restore',archive]));
 assert.deepEqual(m.steps(),['restore']);
});

test('gtmworks restore --version goes back: backs up the current data, makes the install anew and restores the archive', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 m.clear();
 ok(m.gtmworks(['restore',archive]));
 assert.deepEqual(m.installer(),[`${hex('c')} restore ${archive}`]);
 // A plain restore is one installer run under install.sh's own lock and holds no restore marker.
 assert.equal(m.restoreLog(),'');
 // #3168: a restore is a new history for the progress window: the install's generation is kept outside the database the
 // restore replaces, and written onto the row it brought back.
 assert.equal(m.file('.gtmworks-generation'),'1\n');
 assert.equal(m.updates().at(-1),'generation ');
 assert.equal(m.row(),'button=t auto=f state=idle used= generation=1','the restored row carries the new generation');
 m.clear();
 const back=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ADDON_MIGRATIONS:'0001_boards.sql'}});
 ok(back);
 // The go-back holds install.sh's restore marker for every one of its installer runs, and removes it at the end
 // (#378, C5): a `company add` in the middle refuses rather than be lost with the replaced data.
 assert.deepEqual(m.restoreLog().trimEnd().split('\n'),['held','held','held','held'],m.restoreLog());
 assert.equal(existsSync(join(m.dir,'.install-restore')),false,'the restore marker is removed when the go-back ends');
 // After the restore, v1.2.3's update applies its migrations the archive predates.
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${join(m.dir,'backups')}`,`${hex('a')} `,`${hex('a')} restore ${archive}`,`${hex('a')} update`]);
 // A go-back that replaces the database is the next generation of the install too.
 assert.equal(m.file('.gtmworks-generation'),'2\n');
 assert.equal(m.row(),'button=t auto=f state=idle used= generation=2');
 const docker=m.docker().split('\n');
 // The archive is read before anything stops: its entries, then the migrations its database applied.
 const firstChange=docker.findIndex(line=>/ (down|stop)$/.test(line)||/^volume rm /.test(line));
 assert.ok(docker.indexOf('run --rm -i alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -tzf -')>=0&&docker.indexOf('run --rm -i alpine:3.21@sha256:bc21487101ae47172509130ee1092cc273a831968d64b617776d1f69c81e42ab tar -tzf -')<firstChange);
 assert.ok(docker.findIndex(line=>/postgres --single/.test(line))<firstChange);
 // The archive's settings, completed and validated by v1.2.3's own tool, also before anything stops.
 const validated=docker.findIndex(line=>new RegExp(`^run --rm --env-file ${m.dir}/\\.gtmworks-download\\.\\w+/archive\\.complete ${ref('v1.2.3').replace(/[.]/g,'\\.')} node /app/install/lib/install-env\\.mjs validate complete$`).test(line));
 assert.ok(validated>=0&&validated<firstChange,'settings validated by the target release before anything stops');
 assert.ok(docker.some(line=>/ down$/.test(line)),'the stack goes down, its volumes kept by compose');
 assert.equal(docker.filter(line=>/ down /.test(line)||/-v$/.test(line)).length,0);
 assert.ok(docker.includes('volume rm -f gtmworks-install_database gtmworks-install_database-config gtmworks-install_files'),'the agent engine volume is kept');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.match(back.stdout,/The data from before is in .*gtmworks-test\.tgz\./);
});

// A power cut between the old data going and the archive's coming back left an empty install, and "run gtmworks install to
// finish it" would have opened it as a new one. What goes back is written down first, and the updater finishes it.
test('a restore to a release that was cut off is finished by the updater, and nothing else touches the install until then', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.10.0']));
 m.setRow('button=t auto=f state=idle used=');
 const archive=join(m.dir,'backups/gtmworks-it\'s mine.tgz');
 mkdirSync(join(m.dir,'backups')); writeFileSync(archive,'archive');
 m.freeze();
 // Cut off: the installer of the release it goes back to never puts the archive back.
 const cut=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes','--no-backup'],{extra:{RESTORE_FAILS:'1'}});
 assert.notEqual(cut.status,0);
 assert.equal(m.file('.gtmworks-restoring'),`${archive}\nv1.2.3\n\n`);
 const command=`gtmworks restore '${archive.replace("'","'\\''")}' --version v1.2.3 --yes --no-backup`;
 // The run itself says what to do, after whatever tool error stopped it.
 assert.ok(cut.stderr.includes(`The restore did not finish (the reason is above), so gtmworks does not serve until it does. The updater tries again; or put the reason right (a full disk: free space) and run: ${command}.\n`),cut.stderr);
 for(const args of [['install'],['update'],['restore',archive]]) {
  m.clear();
  const refused=m.gtmworks(args);
  assert.equal(refused.status,1,args.join(' '));
  assert.ok(refused.stderr.includes(`its data is not back yet. The updater finishes it, or run: ${command}. Nothing was changed.`),refused.stderr);
  assert.deepEqual(m.steps(),[],args.join(' '));
 }
 const status=m.gtmworks(['status']).stdout;
 assert.ok(status.includes(`A restore stopped in the middle, and its data is not back yet. The updater finishes it, or run: ${command}\n`),status);
 assert.doesNotMatch(status,/did not finish: run gtmworks install/);
 // The updater tries, and one that fails waits an hour.
 m.clear();
 assert.equal(m.gtmworks(['updater'],{extra:{RESTORE_FAILS:'1'}}).status,0);
 assert.deepEqual(m.steps(),['restore']);
 m.clear(); ok(m.gtmworks(['updater'])); assert.deepEqual(m.steps(),[]);
 m.tick(3600); m.clear();
 const done=m.gtmworks(['updater']);
 ok(done);
 assert.match(done.stdout,/^The restore is finished\.$/m);
 assert.ok(m.installer().includes(`${hex('a')} restore ${archive}`),m.installer().join());
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 for(const file of ['.gtmworks-restoring','.gtmworks-restore-tried','.gtmworks-pending']) assert.equal(existsSync(join(m.dir,file)),false,file);
 m.clear(); ok(m.gtmworks(['updater'])); assert.deepEqual(m.steps(),[]);
});

test('a go-back that stops names the backup it took of the data from before', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.10.0']));
 ok(m.gtmworks(['backup']));
 const cut=m.gtmworks(['restore',join(m.dir,'backups/gtmworks-test.tgz'),'--version','v1.2.3','--yes'],{extra:{RESTORE_FAILS:'1'}});
 assert.notEqual(cut.status,0);
 assert.match(cut.stderr,/run: gtmworks restore .* --version v1\.2\.3 --yes --no-backup\. The data from before is in .*gtmworks-test\.tgz\./);
});

test('a plain restore that was cut off is run again, or only started when its data is back', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.setRow('button=t auto=f state=idle used=');
 const archive=join(m.root,'copy.tgz'); writeFileSync(archive,'archive');
 for(const [note,step,words] of [[archive,'restore',/only a part of its data is back\. The updater finishes it, or run: gtmworks restore '.*copy\.tgz'$/m],['restored','install',/The data of a restore is back, and starting it did not finish\. The updater finishes it, or run: gtmworks install$/m]]) {
  writeFileSync(join(m.dir,'.install-restoring'),`${note}\n`);
  assert.match(m.gtmworks(['status']).stdout,words);
  m.clear();
  ok(m.gtmworks(['updater']));
  assert.ok(m.installer().some(line=>step==='restore'?line.endsWith(` restore ${archive}`):line===`${hex('a')} `),m.installer().join());
  rmSync(join(m.dir,'.install-restoring'));
 }
});

// #3168: the generation a restore publishes is greater than both the number this host reached and the restored row's
// own, so a window that read the restored row first never rejects it; a publication the row did not take is kept and the
// updater finishes it without replacing the data again.
test('a restore publishes a generation greater than the restored row\'s, and keeps one the row did not take for the updater', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 // The restored history already reached 6 on another install, and this host has no generation yet: the next one is 7.
 m.setRow('button=t auto=f state=idle used= attempt=2 generation=6');
 ok(m.gtmworks(['restore',archive]));
 assert.equal(m.file('.gtmworks-generation'),'7\n');
 assert.equal(m.row(),'button=t auto=f state=idle used= attempt=2 generation=7');
 // A row that refuses the write keeps the number, and the restore says it is not recorded yet.
 m.setRow('button=t auto=f state=idle used= attempt=2 generation=7');
 const refused=m.gtmworks(['restore',archive],{extra:{GENERATION_WRITE_FAILS:'1'}});
 assert.equal(refused.status,1,refused.stdout+refused.stderr);
 assert.match(refused.stderr,/^The restore finished, but its generation could not be recorded yet: the updater records it on its next run, or run gtmworks install\.$/m);
 assert.equal(m.file('.gtmworks-generation'),'8\n');
 assert.equal(m.file('.gtmworks-generation-pending'),'8\n');
 // The updater finishes it on its next run, without replacing the data again.
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater']));
 assert.equal(existsSync(join(m.dir,'.gtmworks-generation-pending')),false);
 assert.equal(m.row(),'button=t auto=f state=idle used= attempt=2 generation=8');
 // A release from before the column has no window to tell: the file moves on, nothing waits, and the restore succeeds.
 m.setRow('button=t auto=f state=idle used= attempt=2');
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['restore',archive],{extra:{GENERATION_WRITE_FAILS:'1',NO_GENERATION_COLUMN:'1'}}));
 assert.equal(m.file('.gtmworks-generation'),'9\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-generation-pending')),false);
});

// #1672: a release from before #1546 has no Plan board service, and compose removes no container of a service its file
// lacks. Going back to it, with gtmworks restore --version or by putting its two files back by hand, removes the Add-on's
// container, with its gate key and database password, as soon as the install holds that release's files; its schema,
// data and row are the database's and stay, so moving forward again starts it on the same boards.
const removed=m=>m.docker().split('\n').filter(line=>line==='rm -f id-plan-board');
test('going back to a release without the Plan board removes its container and writes nothing on its row (#1672)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.3.0']));
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const extra={ADDON_CONTAINER:'id-plan-board'};
 // A restore onto the release that runs it, and an update to another that has it, leave it running.
 m.clear(); rmSync(m.env.ADDONS_LOG,{force:true});
 ok(m.gtmworks(['restore',archive],{extra}));
 ok(m.gtmworks(['update','--version','v1.3.1'],{extra}));
 assert.equal(m.file('.gtmworks-version'),'v1.3.1\n');
 assert.deepEqual(removed(m),[]);
 const back=m.gtmworks(['restore',archive,'--version','v1.1.0','--yes'],{extra});
 ok(back);
 const docker=m.docker().split('\n');
 // Removed once the old release's files are in place, before its installer runs on the install made anew.
 assert.deepEqual(removed(m),['rm -f id-plan-board']);
 assert.ok(docker.indexOf('rm -f id-plan-board')>docker.findIndex(line=>/^volume rm /.test(line)));
 assert.match(back.stdout,/^This release has no plan-board Add-on: its container is removed; its schema, its data and its row are kept for a release that has it\.$/m);
 assert.deepEqual(m.addons(),[],'nothing is written on the Add-on\'s row');
 assert.match(m.file('docker-compose.install.yml'),/^  web:/m);
 assert.doesNotMatch(m.file('docker-compose.install.yml'),/plan-board/);
});

test('the updater removes the Plan board container an install runs after its files went back by hand to a release without it (#1672)', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const extra={ADDON_CONTAINER:'id-plan-board'};
 m.clear();
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[],'a release with the Add-on keeps it');
 // A compose file read while it is being written (here: cut short) names no service at all: nothing is judged from it.
 writeFileSync(join(m.dir,'docker-compose.install.yml'),'services:\n  db:\n');
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[],'a compose file cut short removes nothing');
 // Nor one cut between the app's service and the Add-on's, which follows it in a release's file.
 writeFileSync(join(m.dir,'docker-compose.install.yml'),readFileSync(join(m.env.FIXTURE,'v1.2.3','docker-compose.install.yml'),'utf8').replace(/  plan-board:[\s\S]*/,''));
 assert.match(m.file('docker-compose.install.yml'),/^  web:$/m);
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[],'a compose file cut short after the app removes nothing');
 // The older release's two files put back by hand, and `sh install.sh update` run: that installer knows no Add-on.
 for(const file of ['install.sh','docker-compose.install.yml']) copyFileSync(join(m.env.FIXTURE,'v1.1.0',file),join(m.dir,file));
 // While a person's update holds the update lock, the files may be mid-swap: the updater leaves the container to the next run.
 const update=await holdLock(t,join(m.home,'.local/state/gtmworks/update.lock'));
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(removed(m),[]);
 await update.release();
 // An updater run from a folder that does not own the install Docker runs (another folder's) removes nothing of it.
 ok(m.gtmworks(['updater'],{extra:{...extra,PROJECT_DIRS:join(m.root,'elsewhere')}}));
 assert.deepEqual(removed(m),[],'only the folder that owns the install removes its Add-on');
 ok(m.gtmworks(['updater'],{extra:{...extra,PROJECT_DIRS:m.dir}}));
 assert.deepEqual(removed(m),['rm -f id-plan-board']);
 m.clear();
 ok(m.gtmworks(['updater']));
 assert.deepEqual(removed(m),[],'nothing left to remove');
});

test('gtmworks restore --version checks the archive and asks before it replaces anything', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const nothingChanged=(result,label)=>{
  assert.equal(result.status,1,label);
  assert.match(result.stderr,/Nothing was changed\./,label);
  assert.deepEqual(m.installer(),[],label);
  assert.doesNotMatch(m.docker(),/ down$|^volume rm |^compose .* stop/m,label);
 };
 const cases=[
  [{},[],/This replaces the data of the gtmworks install in .* with the data in .*old\.tgz, and runs gtmworks v1\.2\.3 on it\..* Run it again with --yes to go on\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\n../etc/passwd'},['--yes'],/is not a gtmworks backup: it holds an unsafe path: \.\.\/etc\/passwd\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\nhome/x'},['--yes'],/it holds an entry no backup holds: home\/x\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\n.env.install'},['--yes'],/not a complete gtmworks backup: it has no var\/lib\/storage\/\./],
  [{ENV_INVALID:'1'},['--yes'],/SUPABASE_PUBLIC_URL must equal APP_ORIGIN\n.*The settings in .*old\.tgz \(its \.env\.install\) are not valid for gtmworks v1\.2\.3, for the reason above\. Nothing was changed\./],
  [{ARCHIVE_MIGRATIONS:'001.sql 002.sql 003.sql'},['--yes'],/old\.tgz holds migrations that gtmworks v1\.2\.3 does not carry \(002\.sql 003\.sql\): a later release made it\./],
  // The Plan board Add-on's migrations count as the archive's own (#1790): a release whose Add-on image does not carry
  // one of them cannot restore it, and says so before anything stops.
  [{ARCHIVE_ADDON_MIGRATIONS:'0001_boards.sql 0014_files.sql'},['--yes'],/old\.tgz holds migrations that gtmworks v1\.2\.3 does not carry \(plan-board\/0014_files\.sql\): a later release made it\./],
  // A presence read that failed is not taken for "no Add-on": the archive is unreadable rather than restored unchecked.
  [{ARCHIVE_ADDON_UNREADABLE:'1'},['--yes'],/Could not read the migrations in .*old\.tgz\./],
  // Every Company's Engine is in the archive as one data folder per Engine under engines/ (#386), named as its folder
  // under .engines/ (its key): an Engine without its data, data without its key, or both layouts at once cannot be
  // restored.
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\nengines/second/\n.engines/first/.env'},['--yes'],/not a complete gtmworks backup: it does not hold every Company Engine\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env\n.engines/second/.env'},['--yes'],/not a complete gtmworks backup: it does not hold every Company Engine\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nopt/data/\nengines/first/\n.engines/first/.env'},['--yes'],/not a gtmworks backup: it holds one Engine's data at opt\/data and every Engine's data under engines\/\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/second/\n.engines/second/.env'},['--yes'],/not a complete gtmworks backup: it does not hold the first Engine\./],
  // An Engine folder's name, and its whole file, are the installer's own (#378, X2): only a name like an Engine and a
  // 64-hex ENGINE_KEY are trusted, before anything stops.
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env',ARCHIVE_ENGINE_KEY:'not-a-key'},['--yes'],/the Engine first has no usable key\./],
  [{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env\nengines/Second_Engine/\n.engines/Second_Engine/.env'},['--yes'],/it names an Engine folder that is not usable \(Second_Engine\)\./],
 ];
 for(const [extra,flags,message] of cases) {
  m.clear();
  const refused=m.gtmworks(['restore',archive,'--version','v1.2.3',...flags],{extra});
  assert.match(refused.stderr,message,JSON.stringify(extra));
  nothingChanged(refused,JSON.stringify(extra));
 }
 // A release from before #349 would refuse the Agents' data only after the volumes are removed: it is asked first.
 const targetInstaller=join(m.env.FIXTURE,'v1.2.3','install.sh');
 const withAgents=readFileSync(targetInstaller,'utf8');
 writeFileSync(targetInstaller,withAgents.replace(/^# restore accepts opt\/data.*\n/m,''));
 m.clear();
 const older=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nopt/data/'}});
 assert.match(older.stderr,/gtmworks v1\.2\.3 cannot restore .*old\.tgz: it holds the Agents' data, which releases before it cannot restore\./);
 nothingChanged(older,'a release before the Agents\' data');
 // A release from before #385 knows no .engines/ either, and is asked before the volumes go.
 writeFileSync(targetInstaller,withAgents.replace(/\.engines\/\*/g,'opt/data'));
 m.clear();
 const noKeys=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\n.engines/first/.env'}});
 assert.match(noKeys.stderr,/gtmworks v1\.2\.3 cannot restore .*old\.tgz: it holds the Engines' keys, which releases before it cannot restore\./);
 nothingChanged(noKeys,'a release before the Engines\' keys');
 writeFileSync(targetInstaller,withAgents);
 // A release from before #386 knows no engines/ either: each Company's Engine data is asked about before the volumes go.
 writeFileSync(targetInstaller,withAgents.replace(/^# restore accepts engines.*\n/m,''));
 m.clear();
 const noEngines=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_ENTRIES:'var/lib/postgresql/data/\netc/postgresql-custom/\nvar/lib/storage/\n.env.install\nengines/first/\n.engines/first/.env'}});
 assert.match(noEngines.stderr,/gtmworks v1\.2\.3 cannot restore .*old\.tgz: it holds each Company's Engine data, which releases before it cannot restore\./);
 nothingChanged(noEngines,'a release before the Engines\' data');
 // An archive whose migrations cannot be read is not taken for one with none.
 m.clear();
 const unread=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_UNREADABLE:'1'}});
 assert.match(unread.stderr,/Could not read the migrations in .*old\.tgz\./);
 nothingChanged(unread,'unreadable');
});

test('gtmworks backup takes an optional destination and keeps backups/ in the install folder as the default', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 ok(m.gtmworks(['backup']));
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${join(m.dir,'backups')}`]);
 const elsewhere=join(m.root,'elsewhere');
 m.clear();
 ok(m.gtmworks(['backup',elsewhere]));
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${elsewhere}`]);
 // A folder named without its whole path is the one where the person stands, not one of that name in the install.
 m.clear();
 ok(m.gtmworks(['backup','my copies']));
 assert.deepEqual(m.installer(),[`${hex('c')} backup ${join(m.work,'my copies')}`]);
 // One destination, and nothing more.
 m.clear();
 const extra=m.gtmworks(['backup',elsewhere,'another']);
 assert.equal(extra.status,2);
 assert.match(extra.stderr,/Unexpected argument: another/);
 assert.deepEqual(m.installer(),[]);
 // An update that did not finish: what to run, in the words of this command.
 rmSync(join(m.dir,'.install-release'));
 const half=m.gtmworks(['backup']);
 assert.equal(half.status,1);
 assert.match(half.stderr,/did not finish, and no backup is taken until it has\. Finish it with: gtmworks install\. Then run gtmworks backup again\. Nothing was archived\./);
 assert.deepEqual(m.installer(),[]);
});

test('gtmworks restore finds backups/<name> in the install folder when the current folder has none', t => {
 const m=machine(t);
 ok(m.line());
 mkdirSync(join(m.dir,'backups'));
 writeFileSync(join(m.dir,'backups/gtmworks-1.tgz'),'archive');
 m.clear();
 const restored=m.gtmworks(['restore','backups/gtmworks-1.tgz']);
 ok(restored);
 assert.deepEqual(m.installer(),[`${hex('c')} restore ${join(m.dir,'backups/gtmworks-1.tgz')}`]);
 assert.match(restored.stdout.trimEnd().split('\n').at(-1)??'',/^The backup .*\/backups\/gtmworks-1\.tgz is restored: gtmworks serves it at/,'its last line says it is done');
 // One in the current folder is the one meant.
 mkdirSync(join(m.work,'backups'));
 writeFileSync(join(m.work,'backups/gtmworks-1.tgz'),'mine');
 m.clear();
 ok(m.gtmworks(['restore','backups/gtmworks-1.tgz']));
 assert.deepEqual(m.installer(),[`${hex('c')} restore ${join(m.work,'backups/gtmworks-1.tgz')}`]);
});

test('gtmworks status reports every service and fails when one is not healthy', t => {
 const m=machine(t);
 ok(m.line());
 const healthy=m.gtmworks(['status']);
 ok(healthy);
 assert.match(healthy.stdout,/^db +healthy$/m);
 assert.match(healthy.stdout,/^web +healthy$/m);
 assert.match(healthy.stdout,/^worker +healthy \(running; it has no health check of its own\)$/m);
 assert.match(healthy.stdout,/http:\/\/gateway:8080\/api\/health 200/);
 assert.equal(healthy.stdout.trim().split('\n').at(-1),'All 3 services are healthy.');
 // backups/ may be a symlink to a disk of its own: the count and total size read the directory it names.
 const disk=join(m.root,'backup-disk');
 mkdirSync(disk);
 const today=new Date().toISOString().slice(0,10).replaceAll('-','');
 writeFileSync(join(disk,`gtmworks-${today}T000000Z-1.tgz`),Buffer.alloc(1024*1024));
 symlinkSync(disk,join(m.dir,'backups'));
 const withBackups=m.gtmworks(['status']);
 ok(withBackups);
 assert.match(withBackups.stdout,/^Backups: 1 archives, [0-9.]+[KMG] in .*\/backups\.$/m);
 assert.doesNotMatch(withBackups.stdout,/^Backups: 1 archives, 0 /m);
 // When the newest one was made says whether the install is backed up; how many there are does not.
 utimesSync(join(disk,`gtmworks-${today}T000000Z-1.tgz`),new Date(Date.now()-3*86400000),new Date(Date.now()-3*86400000));
 assert.match(m.gtmworks(['status']).stdout,/^The newest full backup was made [0-9-]+ [0-9:]+ [A-Z+0-9]+, 72 hours 0 minutes ago\.$/m);
 // An updater that is installed and does not run is told: nothing else shows that the nights go without a backup.
 assert.match(m.gtmworks(['status']).stdout,/^The updater has not run yet, though it is due every minute: until it runs there are no updates and no nightly backup\. If it stops when .* signs out, run: sudo loginctl enable-linger /m);
 writeFileSync(join(m.dir,'.gtmworks-disks.log'),'');
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/The updater (last ran|has not run)/);
 utimesSync(join(m.dir,'.gtmworks-disks.log'),new Date(Date.now()-2*86400000),new Date(Date.now()-2*86400000));
 assert.match(m.gtmworks(['status']).stdout,/^The updater last ran 48 hours 0 minutes ago, though it is due every minute/m);
 // The Plan board counts once the install has it: one that is down is not "All services are healthy".
 const board=m.gtmworks(['status'],{extra:{ADDON_INSTALLED:'1',UNHEALTHY:'plan-board'}});
 assert.equal(board.status,1);
 assert.match(board.stdout,/^plan-board NOT HEALTHY: exited$/m);
 assert.match(board.stderr,/Not healthy: plan-board\./);
 assert.equal(m.gtmworks(['status'],{extra:{ADDON_INSTALLED:'1'}}).stdout.trim().split('\n').at(-1),'All 4 services are healthy.');
 // A disk with little room is named, and a full one is what stopped the install: a repair helps nothing there.
 const df=(/** @type {number} */ megabytes)=>writeFileSync(join(m.root,'bin/df'),`#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 ${megabytes*1024} 99%% /\\n"\n`,{mode:0o755});
 df(1500);
 const low=m.gtmworks(['status']);
 ok(low);
 assert.match(low.stdout,/^The disk of .* has 1500 MB left\. Free space: with too little there is no backup and no update, and when it is full the database stops until there is room\.$/m);
 df(0);
 const full=m.gtmworks(['status'],{extra:{UNHEALTHY:'web'}});
 assert.equal(full.status,1);
 assert.match(full.stderr,/The disk is full\. Not healthy: web\. Free space on it, and what stopped starts again by itself\./);
 assert.doesNotMatch(full.stderr,/Repair with/);
 df(9000);
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/The disk of/);
 const sick=m.gtmworks(['status'],{extra:{UNHEALTHY:'web'}});
 assert.equal(sick.status,1);
 assert.match(sick.stdout,/^web +NOT HEALTHY: exited$/m);
 assert.match(sick.stderr,/Not healthy: web\./);
});

test('CI runs the one line twice, gtmworks status from a new shell, an update, a refusal, a failed update and going back', () => {
 const steps=installJob().steps;
 const step=steps.find(step=>step.env?.INSTALL_REF);
 assert.ok(step,'the job runs the install proof');
 // The one line runs in the proof's last area, after the release install's own update: the whole proof is one step (#402).
 const run=step.run;
 assert.ok(run.indexOf("fail 'the previous release install'")<run.indexOf('# one-line: the one line (#51)'),'after the release install');
 assert.equal(step.env.DOCKER_HOST,'tcp://127.0.0.1:2375');
 assert.ok(steps.indexOf(step)<steps.length-1,'before the step that removes the Docker machine');
 assert.equal(steps.at(-1).run,'bash scripts/ci-install-machine.sh stop','the last step removes the machine (#608)');
 for(const pattern of [
  /line\(\) \{ curl -fsSL "\$GTMWORKS_GET" \| sh -s -- "\$@"; \}/,
  /GTMWORKS_RELEASES="file:\/\/\$releases"/,
  // #3654: the release's own image, by the digest its install.sh pins, never a helper's pull that happened to show a digest.
  /\[\[ \$first == \*@sha256:\* \]\] \|\| fail/,
  /grep -Fx "gtmworks v0\.0\.0: \$first" one-line\.log \|\| fail 'the log shows the image pulled by digest'/,
  /if grep -Ei 'compose build\|\\\[\\\+\\\] Building' one-line\.log; then fail/,
  /http:\/\/gateway:8080\/api\/health 200/,
  /for run in again held version; do/,
  // #904: one run again while a stand-in updater tick holds the install lock: the installer waits for it, then repairs.
  /flock "\$dir\/\.install\.lock" sh -c ': > "\$1"; exec sleep 30' sh "\$RUNNER_TEMP\/tick-held" & tick=\$!/,
  /grep -F 'Waiting up to 60 seconds for the updater' "one-line-\$run\.log" \|\| fail/,
  /args=\(--version v0\.0\.0\)/,
  /\[\[ \$\(sha256sum < \.env\.install\) == "\$checksum" \]\]/,
  /one-line-probe/,
  /env -i HOME="\$HOME" [^\n]*\\\n\s+sh -lc 'command -v gtmworks && gtmworks status'/,
  /All \[0-9\]\+ services are healthy/,
  /gtmworks update \|\| fail 'gtmworks update'/,
  /git -C "\$workspace" show "\$older_command:scripts\/get\.sh" \| sed '\/\^ \*elif \\\[ "\$operation" = sign-in \\\]\/d' > gtmworks\.sh\.older/,
  /grep -Fx 'Unexpected argument: claude' "\$RUNNER_TEMP\/older-command\.log"/,
  /grep -Fx 'gtmworks sign-in claude needs --company <id-or-name>\.' "\$RUNNER_TEMP\/updated-command\.log"/,
  /\^Backup: /,
  /To go back to v0\.0\.0: gtmworks restore '\$archive' --version v0\.0\.0/,
  /gtmworks v0\.0\.1 is running: \$next/,
  /if gtmworks update --version v0\.0\.0 > /,
  /owners=\$\(owned_by_others "\$dir"\)/,
  /find "\$1" -xdev ! -user "\$\(id -u\)" ! -path '\*\/\.work-disks\/\*\/fs'/,
  /gtmworks update --version v0\.0\.2 --no-backup/,
  /Applying migration: 99999999999999_failure\.sql/,
  /\[\[ \$\(compose ps -q web\) == "\$old_web" \]\]/,
  /to_regclass\('public\.update_should_rollback'\) is null/,
  /eval "\$back"/,
  /services=\$\(compose config --services\) \|\| fail [^\n]*\n\s*\[\[ -n \$services \]\] \|\| fail [^\n]*\n\s*for service in \$services; do/,
  /if eval "\$back" < \/dev\/null > [^\n]*; then [^\n]*fail 'going back without --yes must ask first'/,
  /eval "\$back --yes" \|\| fail/,
  /if line --dir "\$fresh" > [^\n]*; then [^\n]*fail 'a second install folder must be refused'/,
  /\[\[ ! -e \$fresh \]\]/,
  /line --version v0\.0\.0 --dir "\$fresh" \|\| fail/,
  /grep -Fx "Installing gtmworks v0\.0\.0 into \$fresh\."/,
  /\[\[ \$\(web_image\) == \$\(docker image inspect -f '\{\{\.Id\}\}' "\$first"\) \]\]/,
 ]) assert.match(run,pattern);
 // The per-service loop reads a list it checked is not empty.
 assert.doesNotMatch(run,/for service in \$\(compose config --services\)/);
 // The --version run names a release that is not the latest, in a folder of its own, after the first install is gone.
 const versionRun=run.indexOf('line --version v0.0.0 --dir "$fresh"');
 assert.ok(versionRun>run.lastIndexOf('compose down -v'));
 assert.ok(run.lastIndexOf(`'[{"tag_name":"v0.0.0"},{"tag_name":"v0.0.1"}]'`,versionRun)>run.indexOf('eval "$back --yes"'));
 // #437: the older command is swapped in before the update, and sign-in is run after it.
 assert.ok(run.indexOf('older-command.log')<run.indexOf("gtmworks update || fail")&&run.indexOf("gtmworks update || fail")<run.indexOf('updated-command.log'));
 // The failing update runs after the successful one, and the refusal reads back the running image and migrations.
 assert.ok(run.indexOf('--version v0.0.2')>run.indexOf("gtmworks update || fail"));
 assert.match(run,/\[\[ \$\(web_image\) == "\$image" && \$\(cat \.install-release\) == "\$next"/);
 assert.match(run,/migrations \| diff -u "\$RUNNER_TEMP\/updated-migrations" -/);
});

// #378 (T4): the archive-layout check is the target installer's own `check-restore`, so get.sh and install.sh cannot drift.
test('gtmworks restore --version asks the target release\'s own installer to check the archive', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const release=join(m.env.FIXTURE,'v1.2.3');
 writeFileSync(join(release,'install.sh'),`#!/bin/sh
release_image=${ref('v1.2.3')}
# check-restore
if [ "$1" = check-restore ]; then echo 'The backup does not hold an Engine for every Company.' >&2; exit 1; fi
exit 0
`);
 writeFileSync(join(release,'docker-compose.install.yml'),composeTemplate.replaceAll('@REF@',ref('v1.2.3')).replaceAll('@ADDON@',addonRef('v1.2.3')));
 m.clear();
 const refused=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']);
 assert.notEqual(refused.status,0);
 assert.match(refused.stderr,/The backup does not hold an Engine for every Company\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[],'nothing was restored or backed up');
 assert.doesNotMatch(m.docker(),/ down$|^volume rm /,'nothing stopped or removed');
});

// #4411: a gzip archive has no index, so a list is one full read of it. A release that checks the archive itself reads it
// for that check; get.sh lists it only for a release without the check.
test('gtmworks restore --version lists the archive itself only for a release that cannot check it', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const lists=()=>m.docker().split('\n').filter(line=>/ tar -tzf -$/.test(line)).length;
 const targetInstaller=join(m.env.FIXTURE,'v1.2.3','install.sh');
 const before=readFileSync(targetInstaller,'utf8');
 // The stand-in without check-restore: get.sh lists the archive once, and refuses one it cannot list.
 m.clear();
 const unlisted=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{ARCHIVE_UNLISTED:'1'}});
 assert.equal(unlisted.status,1);
 assert.match(unlisted.stderr,/old\.tgz cannot be read as a gtmworks backup archive\. Nothing was changed\./);
 assert.deepEqual(m.installer(),[],'nothing was restored or backed up');
 m.clear();
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(lists(),1,'a release without the check: listed once');
 // The same release with check-restore goes back whole, and the archive is not listed beside its check.
 ok(m.gtmworks(['update']));
 writeFileSync(targetInstaller,before.replace('case "$op" in\n','case "$op" in\n check-restore) echo \'The backup can be restored.\'; exit 0;;\n'));
 m.clear();
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(lists(),0,'a release with the check: not listed again');
 assert.deepEqual(m.installer().map(line=>line.replace(/^\w+ /,'').split(' ')[0]),['check-restore','backup','','restore','update'],'checked by the target release first, then the whole go-back');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
});

test('the install guide installs with the one line, keeps the source route under From source, and updates with gtmworks update', () => {
 const readme=readFileSync('README.md','utf8');
 const guide=readFileSync('docs/install.md','utf8');
 const line=`curl -fsSL https://raw.githubusercontent.com/${repo}/main/scripts/get.sh | sh`;
 assert.ok(readme.includes(line),'README installs with the one line');
 assert.ok(readme.includes('](docs/install.md)'),'README links the install guide');
 const install=guide.split(/^## Install$/m)[1].split(/^## /m)[0];
 const firstBlock=install.match(/```sh\n([^`]*)```/)[1].trim();
 assert.equal(firstBlock,line);
 assert.ok(install.trim().startsWith('On a Linux server with Docker, run:'));
 const source=install.split(/^### From source$/m)[1];
 assert.ok(source,'Install has a From source subsection');
 assert.match(source,/sh scripts\/install\.sh/);
 assert.doesNotMatch(install.split(/^### From source$/m)[0],/sh scripts\/install\.sh/);
 const update=guide.split(/^## Update$/m)[1].split(/^## /m)[0];
 assert.match(update,/```sh\ngtmworks update /);
 assert.doesNotMatch(update,/scripts\/install\.sh/);
 // The line on the install guide is the one get.sh prints.
 assert.ok(spawnSync('sh',[getScript,'--help'],{encoding:'utf8'}).stderr.includes(line));
 assert.match(getText,/GTMWORKS_RELEASES/);
 // #378 S4: memory lives in the Company's Engine, so no agent can repeat another Company's facts; the memory figure
 // names the install job's idle-Engine measurement as where it comes from.
 assert.doesNotMatch(guide,/repeat facts from one company/);
 assert.match(guide,/install job prints the memory one idle Engine uses/);
});

// A version whose pages never come up is not repaired by gtmworks install, which runs that same version again, and a full
// backup is refused while an update is unfinished: so install, update and going back each refused, naming the other.
test('an update by hand that does not come up names the way back until it is whole, and that way works from there', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const broken={FAIL_REF:ref('v1.3.0'),FAIL_AFTER_MIGRATE:'1'};
 const failed=m.gtmworks(['update','--version','v1.3.0'],{extra:broken});
 assert.equal(failed.status,3);
 const line=/^If that does not bring it up, go back to gtmworks v1\.2\.3, with what was there at [0-9-]+ [0-9:]+ [A-Z+0-9]+: gtmworks restore '(.*\/backups\/gtmworks-[^']+\.tgz)' --version v1\.2\.3$/m;
 assert.match(failed.stderr,line);
 const archive=line.exec(failed.stderr)?.[1]??'';
 for(const [args,extra,said] of [[['install'],broken,'stderr'],[['update'],{},'stderr'],[['status'],{},'stdout']]) {
  const told=m.gtmworks(args,{extra});
  assert.match(told[said],line,args[0]);
 }
 // What it asks names all it replaces, the Agents' own data included, and what is saved first.
 const asked=m.gtmworks(['restore',archive,'--version','v1.2.3']);
 assert.match(asked.stderr,/its Agents' memory, conversations and work folders, .* The database is copied first, and the files written since that backup are saved\. Run it again with --yes/);
 assert.doesNotMatch(asked.stderr,/data is kept/);
 const takenAt=m.file('.gtmworks-way-back').split('\n')[2];
 m.clear();
 const back=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']);
 ok(back);
 assert.match(back.stdout,/^Copy of the current database: .*\/backups\/database-.*\.dump$/m,'what was written since is kept');
 // The files too, which the copy of the database does not hold: everything written since the backup began, saved before
 // the archive takes their place.
 assert.deepEqual(m.steps(),['save-since','restore','update']);
 const saved=/^The files written since that backup are saved in (.*\/backups\/written-since-backup-[^/]+\/files\.tgz)\.$/m.exec(back.stdout)?.[1]??'';
 assert.equal(readFileSync(saved,'utf8'),`files written since ${takenAt}\n`);
 assert.doesNotMatch(m.installer().join('\n'),/ backup /);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 assert.doesNotMatch(m.gtmworks(['status']).stdout,/go back to gtmworks/);
 // A copy that cannot be made changes nothing, and says how to go on without one.
 assert.equal(m.gtmworks(['update','--version','v1.3.0'],{extra:broken}).status,3);
 const stuck=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{DUMP_FAILS:'1'}});
 assert.equal(stuck.status,1);
 assert.match(stuck.stderr,/The database could not be copied, so nothing was changed\. .* add --no-backup\./);
 m.clear();
 const full=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{SAVE_FAILS:'1'}});
 assert.equal(full.status,1);
 assert.match(full.stderr,/The files written since that backup could not be saved, so nothing was changed\. .* add --no-backup\./);
 assert.deepEqual(m.steps(),['save-since'],'nothing is replaced');
 // The save leaves everything stopped for the restore: one that stops before it replaces anything starts it again.
 m.clear();
 const record=join(m.dir,'.gtmworks-restoring');
 const cut=m.gtmworks(['restore',archive,'--version','v1.2.3','--yes'],{extra:{RECORD_UNWRITABLE:record}});
 assert.equal(cut.status,1);
 assert.match(cut.stderr,/Could not write .*\.gtmworks-restoring .*, so nothing was replaced\. What the save of the files stopped is started again\./);
 assert.match(m.docker(),/^compose .* start$/m);
 assert.match(m.docker(),/^start id-engine-running$/m);
 assert.doesNotMatch(m.docker(),/^(compose .* down|volume rm)\b/m);
 rmSync(record,{recursive:true,force:true});
 // An update whose migrations rolled back serves on its own files again: there is nothing to go back from.
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(m.gtmworks(['update','--version','v1.3.0'],{extra:{FAIL_REF:ref('v1.3.0')}}).status,3);
 assert.equal(existsSync(join(m.dir,'.gtmworks-way-back')),false);
});

test('a version that does not exist is told as that, and not as a machine without internet', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const none=m.gtmworks(['update','--version','v7.7.7']);
 assert.equal(none.status,1);
 assert.match(none.stderr,/A 404 is a version that does not exist; the ones that do are at https:\/\/github\.com\/.*\/releases/);
 assert.doesNotMatch(none.stderr,/internet access/);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 // No answer at all is the machine's own.
 writeFileSync(join(m.root,'bin/curl'),'#!/bin/sh\necho "curl: (6) Could not resolve host" >&2\nexit 6\n',{mode:0o755});
 assert.match(m.gtmworks(['update','--version','v1.3.0']).stderr,/Could not download .*\. Check this machine's internet access, then run this again\./);
});
