import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, symlinkSync, cpSync, realpathSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { getText, repo, hex, mainHex, mainAddonHex, ref, sandboxRef, mainRef, mainSandboxRef, alpineRef, tools, machine, ok, utc } from './get-machine.mjs';

// The one line, the gtmworks command and its restores (#51, #52), and the designated main install's eligibility and warm-up, on the
// machine of tests/get-machine.mjs. The updater's other tests are in the get-*.test.mjs files beside this one, so they run side by side.

test('options: each wrong one stops with usage before Docker, curl or any folder is touched', t => {
 const m=machine(t);
 for(const args of [['--version','1.2.3'],['--version','v1.2'],['--version=v1.2.3-rc1'],['--channel','beta'],['--version','v1.2.3','--channel','main'],
  ['--no-backup'],['status','--version','v1.2.3'],['backup','--channel','main'],['restore'],['frobnicate'],['--dir'],['--bogus'],['update','extra'],['status','--no-backup'],['update','--yes'],['--version',`main@sha256:${mainHex}`],['backup','--version',`main@sha256:${mainHex}`],['update','--version','main@sha256:abc'],
  ['sign-in','--company','Acme'],['sign-in','gemini','--company','Acme'],['sign-in','claude'],['status','--company','Acme'],['sign-in','claude','--company']]) {
  const result=m.line(args);
  assert.equal(result.status,2,`${args.join(' ')}: ${result.stderr}`);
  assert.match(result.stderr,/Usage:/,args.join(' '));
  assert.equal(m.docker()+m.curl(),'',args.join(' '));
  assert.deepEqual(readdirSync(m.home),[],args.join(' '));
 }
 // The gtmworks command told nothing does nothing; help is not an error.
 assert.equal(m.line(['--command']).status,2);
 const help=m.line(['--help']);
 assert.equal(help.status,0);
 assert.match(help.stderr,/--channel stable/);
 assert.equal(m.docker(),'');
});

test('gtmworks sign-in claude runs the Engine\'s own Claude sign-in in the Company\'s Engine, found by its record (#384)', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 // The sign-in's Engine lookup is the installer's own (#378, T4), as the Company commands are: get.sh only hands it on.
 assert.doesNotMatch(getText,/engine_row|company_engines/);
 assert.match(getText,/sh \.\/install\.sh sign-in "\$provider" --company "\$company"/);
 // The real installer runs here, because it owns the lookup and the container the sign-in runs in.
 writeFileSync(join(m.dir,'install.sh'),readFileSync('scripts/install.sh','utf8').replace('release_image=',`release_image=${ref('v1.10.0')}`).replace('sandbox_image=',`sandbox_image=${sandboxRef('v1.10.0')}`));
 const row='http://gtmworks-engine-first:8642|PQ Learning\n';
 // By the Company's name: the record names the Engine, and the Engine's own sign-in runs in it on its root profile.
 writeFileSync(m.env.DB_FILE,row);
 const named=m.gtmworks(['sign-in','claude','--company','PQ Learning']);
 ok(named,'sign-in by name');
 assert.match(named.stdout,/Signing PQ Learning in to Claude on its Engine: gtmworks-engine-first/);
 assert.match(named.stdout,/https:\/\/claude\.example\/oauth/);
 const docker=m.docker();
 assert.match(docker,/exec -T db psql .*-v company=PQ Learning/);
 assert.match(docker,/exec -i -u hermes gtmworks-engine-first hermes auth add anthropic --type oauth --no-browser/);
 // By the Company's id, the same Engine.
 m.clear();
 ok(m.gtmworks(['sign-in','claude','--company','c-1']),'sign-in by id');
 assert.match(m.docker(),/exec -i -u hermes gtmworks-engine-first hermes auth add anthropic/);
 // A Company the install does not have, or a name two Companies share: a plain message, and no Engine is asked.
 m.clear(); writeFileSync(m.env.DB_FILE,'');
 const missing=m.gtmworks(['sign-in','claude','--company','Nope']);
 assert.notEqual(missing.status,0);
 assert.match(missing.stderr,/No Company in .* is named Nope/);
 assert.doesNotMatch(m.docker(),/auth add anthropic/);
 writeFileSync(m.env.DB_FILE,'http://gtmworks-engine-first:8642|Same\nhttp://gtmworks-engine-first:8642|Same\n');
 const two=m.gtmworks(['sign-in','claude','--company','Same']);
 assert.notEqual(two.status,0);
 assert.match(two.stderr,/More than one Company .* is named Same/);
 assert.doesNotMatch(m.docker(),/auth add anthropic/);
 // A record whose address names no Engine container of this install: refused, and nothing is run.
 m.clear(); writeFileSync(m.env.DB_FILE,'http://db:5432|PQ Learning\n');
 const stray=m.gtmworks(['sign-in','claude','--company','PQ Learning']);
 assert.notEqual(stray.status,0);
 assert.match(stray.stderr,/names no Engine of this install/);
 assert.doesNotMatch(m.docker(),/auth add anthropic/);
 // The whole address must name an Engine of this install: no trailing path, port or host part slips past the check.
 for(const address of ['http://gtmworks-engine-first:9999','http://gtmworks-engine-first:8642/other','http://gtmworks-engine-first.evil:8642','https://gtmworks-engine-first:8642']) {
  m.clear(); writeFileSync(m.env.DB_FILE,`${address}|PQ Learning\n`);
  const refused=m.gtmworks(['sign-in','claude','--company','PQ Learning']);
  assert.notEqual(refused.status,0,address);
  assert.match(refused.stderr,/names no Engine of this install/,address);
  assert.doesNotMatch(m.docker(),/auth add anthropic/,address);
 }
 // A Company's name may hold `|`: the address is read first, so the name can never move the sign-in into another
 // Company's Engine, and the whole address is checked before anything runs.
 m.clear(); writeFileSync(m.env.DB_FILE,'http://gtmworks-engine-first:8642|Acme|x://gtmworks-engine-other/\n');
 const hostile=m.gtmworks(['sign-in','claude','--company','Acme|x://gtmworks-engine-other/']);
 ok(hostile,'a hostile Company name');
 assert.match(hostile.stdout,/Signing Acme\|x:\/\/gtmworks-engine-other\/ in to Claude on its Engine: gtmworks-engine-first/);
 assert.match(m.docker(),/exec -i -u hermes gtmworks-engine-first hermes auth add anthropic --type oauth --no-browser/);
 assert.doesNotMatch(m.docker(),/-u hermes gtmworks-engine-other/);
});

test('gtmworks company password-link is the installer\'s own, handed on with its Company and email (#955)', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 const result=m.gtmworks(['company','password-link','Acme','--email','a@example.com']);
 ok(result,'company password-link');
 // get.sh keeps the gtmworks command's own options, then hands the rest of the line to install.sh, which owns the
 // Company scripts: the new subcommand reaches it unchanged, as `company add` and `company link` do.
 assert.deepEqual(m.installer(),[`${hex('c')} company password-link Acme --email a@example.com`]);
});

test('gtmworks install-owner hands its email to the installer, and --email belongs to it alone (#2685)', t => {
 const m=machine(t);
 ok(m.line());
 m.clear();
 ok(m.gtmworks(['install-owner','--email','a@example.com']),'install-owner');
 assert.deepEqual(m.installer(),[`${hex('c')} install-owner --email a@example.com`]);
 m.clear();
 const missing=m.gtmworks(['install-owner']);
 assert.notEqual(missing.status,0);
 assert.match(missing.stderr,/gtmworks install-owner needs --email <email>/);
 const elsewhere=m.gtmworks(['status','--email','a@example.com']);
 assert.notEqual(elsewhere.status,0);
 assert.match(elsewhere.stderr,/--email belongs to gtmworks install-owner\./);
 assert.deepEqual(m.installer(),[],'a refused command runs no installer');
});

test('the line installs the highest published vX.Y.Z by default, --version that release, --dir that folder', t => {
 const m=machine(t);
 const latest=m.line();
 ok(latest);
 const urls=m.curl().split('\n');
 assert.equal(urls[0],`https://api.github.com/repos/${repo}/releases?per_page=100&page=1`);
 for(const file of ['docker-compose.install.yml','install.sh']) assert.ok(urls.includes(`https://github.com/${repo}/releases/download/v1.10.0/${file}`),file);
 assert.match(latest.stdout,new RegExp(`^Installing gtmworks v1\\.10\\.0 into ${m.dir}\\.$`,'m'));
 assert.match(latest.stdout,new RegExp(`^gtmworks v1\\.10\\.0: ${ref('v1.10.0').replace(/[.]/g,'\\.')}$`,'m'));
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.10.0/install.sh'),'utf8'));
 assert.deepEqual(m.installer(),[`${hex('c')} `]);
 // The install script's own last line (the setup link or address) stays the last line.
 assert.equal(latest.stdout.trim().split('\n').at(-1),'gtmworks is ready: http://localhost:3000/sign-in');
 // Nothing is left of the download.
 assert.deepEqual(readdirSync(m.dir).filter(name=>name.startsWith('.gtmworks-download')),[]);

 for(const [args,folder] of [[['--version','v1.2.3','--dir','elsewhere'],join(m.work,'elsewhere')],[['--version=v1.3.0',`--dir=${join(m.root,'abs')}`],join(m.root,'abs')]]) {
  m.clear();
  // The install before was removed with its data (compose down -v): one machine runs one install.
  rmSync(m.env.DB_FILE,{force:true});
  ok(m.line(args),args.join(' '));
  const tag=args[0].includes('=')?args[0].split('=')[1]:args[1];
  assert.doesNotMatch(m.curl(),/api\.github\.com/,'a named version reads no list');
  assert.match(m.curl(),new RegExp(`/releases/download/${tag.replace(/[.]/g,'\\.')}/install\\.sh`));
  assert.equal(readFileSync(join(folder,'.gtmworks-version'),'utf8'),`${tag}\n`);
  // The command runs the copy in the folder it was installed into.
  assert.match(readFileSync(join(m.home,'.local/bin/gtmworks'),'utf8'),new RegExp(`exec sh '${folder}'/gtmworks\\.sh --command --dir '${folder}' "\\$@"`));
 }
 // No published release: a plain message, not a guess.
 const none=machine(t,{list:['nightly']});
 const refused=none.line();
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/No gtmworks release is published yet/);
});

test('--channel main installs the main image by its digest, with the two files written from inside that image', t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 const docker=m.docker();
 assert.match(docker,new RegExp(`^pull ghcr\\.io/${repo}:main$`,'m'));
 // The main image names the work sandbox image built from its own commit (#392), so no sandbox is pulled by the
 // `:main` tag, which another main build may have moved, and the install script pins the one the image names.
 assert.doesNotMatch(docker,new RegExp(`^pull ghcr\\.io/${repo}-sandbox`,'m'));
 assert.match(docker,new RegExp(`^run --rm --user \\d+:\\d+ -v ${m.dir}/\\.gtmworks-download\\.\\w+:/out -w /app/release-source ${mainRef.replace(/[.]/g,'\\.')} node scripts/release-assets\\.mjs ${mainRef.replace(/[.]/g,'\\.')} /out$`,'m'));
 assert.equal(m.curl().includes('releases'),false);
 assert.match(m.file('install.sh'),new RegExp(`^release_image=${mainRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(m.file('install.sh'),new RegExp(`^sandbox_image=${mainSandboxRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.equal(m.file('.gtmworks-version'),'main\n');
 // A repair keeps the main build it runs: moving to a newer one is an update, which backs up first.
 m.clear();
 ok(m.line());
 assert.doesNotMatch(m.docker(),/^pull /m);
});

test('the main image holds what --channel main runs, and release-assets.mjs writes the two files from it', t => {
 const dockerfile=readFileSync('Dockerfile','utf8');
 assert.match(dockerfile,/^COPY --from=build --chown=node:node \/app\/docker-compose\.install\.yml \.\/release-source\/$/m);
 assert.match(dockerfile,/^COPY --from=build --chown=node:node \/app\/scripts\/install\.sh \/app\/scripts\/get\.sh \/app\/scripts\/release-assets\.mjs \/app\/scripts\/engine-template\.yml \/app\/scripts\/engine-managed\.yml \/app\/scripts\/engine-managed\.env \/app\/scripts\/engine-listener-address\.py \/app\/scripts\/engine-listener-address\.sh \/app\/scripts\/engine-after-stop\.sh \/app\/scripts\/engine-codex-accounts\.sh \/app\/scripts\/engine-pool-order\.sh \/app\/scripts\/engine-profile-configs\.sh \/app\/scripts\/engine-dashboard-theme\.yaml \/app\/scripts\/engine-dashboard-theme\.sh \/app\/scripts\/engine-ssh\.sh \.\/release-source\/scripts\/$/m);
 // /app/release-source laid out as the image holds it, run as get.sh runs it there.
 const source=mkdtempSync(join(tmpdir(),'gtmworks-release-source-'));
 t.after(()=>rmSync(source,{recursive:true,force:true}));
 mkdirSync(join(source,'scripts'));
 cpSync('docker-compose.install.yml',join(source,'docker-compose.install.yml'));
 for(const file of ['install.sh','release-assets.mjs','engine-template.yml','engine-managed.yml','engine-managed.env','engine-listener-address.py','engine-listener-address.sh','engine-after-stop.sh','engine-codex-accounts.sh','engine-pool-order.sh','engine-profile-configs.sh','engine-dashboard-theme.yaml','engine-dashboard-theme.sh','engine-ssh.sh']) cpSync(join('scripts',file),join(source,'scripts',file));
 // The release workflow builds the sandbox image first and the main image records it (Dockerfile, sandbox-image), so the
 // two arguments get.sh passes, also the command of an install from before the work sandbox, pin that sandbox (#392).
 assert.match(dockerfile,/^RUN if \[ -n "\$GTMWORKS_SANDBOX_IMAGE" \]; then printf '%s\\n' "\$GTMWORKS_SANDBOX_IMAGE" > \.\/release-source\/sandbox-image; fi$/m);
 writeFileSync(join(source,'sandbox-image'),`${mainSandboxRef}\n`);
 // The Plan board Add-on's image the release workflow pinned for that build (#1546) is beside it the same way: without it
 // the build writes no install files.
 assert.match(dockerfile,/^RUN if \[ -n "\$GTMWORKS_PLAN_BOARD_IMAGE" \]; then printf '%s\\n' "\$GTMWORKS_PLAN_BOARD_IMAGE" > \.\/release-source\/plan-board-image; fi$/m);
 const unpinned=spawnSync(process.execPath,['scripts/release-assets.mjs',mainRef,join(source,'out')],{cwd:source,encoding:'utf8'});
 assert.equal(unpinned.status,2,unpinned.stderr);
 const mainPlanBoardRef=`ghcr.io/${repo}-plan-board:0.1.0@sha256:${'c'.repeat(64)}`;
 writeFileSync(join(source,'plan-board-image'),`${mainPlanBoardRef}\n`);
 const result=spawnSync(process.execPath,['scripts/release-assets.mjs',mainRef,join(source,'out')],{cwd:source,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 assert.match(readFileSync(join(source,'out/docker-compose.install.yml'),'utf8'),new RegExp(`image: ${mainPlanBoardRef.replace(/[.]/g,'\\.')}`));
 assert.match(readFileSync(join(source,'out/install.sh'),'utf8'),new RegExp(`^release_image=${mainRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(readFileSync(join(source,'out/install.sh'),'utf8'),new RegExp(`^sandbox_image=${mainSandboxRef.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(readFileSync(join(source,'out/docker-compose.install.yml'),'utf8'),new RegExp(`image: ${mainRef.replace(/[.]/g,'\\.')}`));
});

test('missing Docker, or Docker Compose older than v2.20: a plain message naming what to install, nothing changed', t => {
 const missing=machine(t,{docker:false});
 const noDocker=missing.line();
 assert.equal(noDocker.status,1);
 assert.match(noDocker.stderr,/needs Docker, which is not installed/);
 assert.match(noDocker.stderr,/Install Docker Engine \(https:\/\/docs\.docker\.com\/engine\/install\/\)/);
 assert.match(noDocker.stderr,/Nothing was changed\./);
 assert.deepEqual(readdirSync(missing.home),[]);
 assert.equal(missing.curl(),'');
 const m=machine(t);
 for(const [extra,found] of [[{COMPOSE_VERSION:'2.19.1'},'2\\.19\\.1'],[{COMPOSE_VERSION:'v1.29.2'},'1\\.29\\.2'],[{COMPOSE_MISSING:'1'},'none']]) {
  m.clear();
  const old=m.line([],{extra});
  assert.equal(old.status,1,JSON.stringify(extra));
  assert.match(old.stderr,new RegExp(`needs Docker Compose v2\\.20 or newer \\(the docker compose plugin\\); this machine has ${found}\\.`));
  assert.match(old.stderr,/docs\.docker\.com\/compose\/install/);
  assert.match(old.stderr,/Nothing was changed\./);
  assert.deepEqual(readdirSync(m.home),[]);
  assert.equal(m.curl(),'');
 }
 const unreachable=m.line([],{extra:{INFO_EXIT:'1'}});
 assert.equal(unreachable.status,1);
 assert.match(unreachable.stderr,/cannot reach it/);
 assert.deepEqual(readdirSync(m.home),[]);
 // flock is how one update at a time on this machine is kept: a machine without it is told what to install.
 const withoutFlock=join(m.root,'tools-without-flock');
 mkdirSync(withoutFlock);
 for(const name of readdirSync(tools)) if(name!=='flock') symlinkSync(join(tools,name),join(withoutFlock,name));
 m.clear();
 const noFlock=m.line([],{extra:{PATH:`${join(m.root,'bin')}:${withoutFlock}`}});
 assert.equal(noFlock.status,1);
 assert.match(noFlock.stderr,/needs flock/);
 assert.match(noFlock.stderr,/Nothing was changed\./);
 assert.deepEqual(readdirSync(m.home),[]);
 assert.equal(m.curl(),'');
 // Versions that pass reach the next check: there is no install to report on yet.
 for(const version of ['2.20.0','v2.20.0','2.29.1-desktop.1','3.0.0']) {
  const passed=m.line(['status'],{extra:{COMPOSE_VERSION:version}});
  assert.equal(passed.status,1,version);
  assert.match(passed.stderr,/There is no gtmworks install in/,version);
 }
});

test('the line adds ~/.local/bin to a shell profile only when no profile names it', t => {
 const m=machine(t);
 writeFileSync(join(m.home,'.bashrc'),'# my bashrc\n');
 ok(m.line());
 const pathLine='export PATH="$HOME/.local/bin:$PATH"';
 for(const profile of ['.profile','.bashrc']) assert.equal(readFileSync(join(m.home,profile),'utf8').split('\n').filter(line=>line===pathLine).length,1,profile);
 assert.equal(existsSync(join(m.home,'.zshrc')),false);
 // Again: nothing more is added.
 const again=m.line();
 ok(again);
 for(const profile of ['.profile','.bashrc']) assert.equal(readFileSync(join(m.home,profile),'utf8').split('\n').filter(line=>line===pathLine).length,1,profile);
 assert.match(again.stdout,/already puts ~\/\.local\/bin on the PATH/);
 // Ubuntu's own ~/.profile names it already; and a PATH that has it touches no profile at all.
 const ubuntu=machine(t);
 const stock='if [ -d "$HOME/.local/bin" ] ; then\n    PATH="$HOME/.local/bin:$PATH"\nfi\n';
 writeFileSync(join(ubuntu.home,'.profile'),stock);
 ok(ubuntu.line());
 assert.equal(readFileSync(join(ubuntu.home,'.profile'),'utf8'),stock);
 const onPath=machine(t);
 ok(onPath.line([],{extra:{PATH:`${join(onPath.home,'.local/bin')}:${onPath.env.PATH}`}}));
 assert.equal(existsSync(join(onPath.home,'.profile')),false);
 // The command it put there runs the copy kept in the install folder, which is this script.
 assert.equal(readFileSync(join(m.dir,'gtmworks.sh'),'utf8'),getText);
 ok(m.gtmworks(['status']));
});

test('the line run from a pipe takes the command from the image it installs, and run again repairs the same release', t => {
 const m=machine(t);
 ok(m.piped(['--version','v1.2.3']));
 assert.match(m.docker(),new RegExp(`^run --rm ${ref('v1.2.3').replace(/[.]/g,'\\.')} cat /app/release-source/scripts/get\\.sh$`,'m'));
 assert.doesNotMatch(m.curl(),/raw\.githubusercontent/);
 assert.equal(m.file('gtmworks.sh'),getText);
 const secrets=m.file('.env.install');
 m.clear();
 const repaired=m.piped();
 ok(repaired);
 assert.match(repaired.stdout,new RegExp(`^Repairing gtmworks v1\\.2\\.3 in ${m.dir}; its keys and data are kept\\.$`,'m'));
 assert.equal(m.file('.env.install'),secrets);
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(m.installer(),[`${hex('a')} `]);
 // Naming another release on an existing install changes nothing and names the update instead.
 m.clear();
 const other=m.piped(['--version','v1.3.0']);
 assert.equal(other.status,1);
 assert.match(other.stderr,/already runs gtmworks v1\.2\.3\. To move it to v1\.3\.0, run: gtmworks update --version v1\.3\.0\. Nothing was changed\./);
 assert.equal(m.curl()+m.installer().join(''),'');
});

test('gtmworks update backs up first, then prints the backup path and the exact command to go back', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const takenAt=m.freeze();
 const updated=m.gtmworks(['update'],{extra:{TZ:'UTC'}});
 ok(updated);
 const archive=join(m.dir,'backups/gtmworks-test.tgz');
 // The previous release's installer backs up; the new release's installer updates.
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('c')} update`]);
 assert.match(m.docker(),new RegExp(`^pull ${ref('v1.10.0').replace(/[.]/g,'\\.')}$`,'m'));
 const lines=updated.stdout.trim().split('\n');
 assert.ok(lines.includes(`Digest: sha256:${hex('c')}`));
 assert.ok(lines.includes(`gtmworks v1.10.0 is running: ${ref('v1.10.0')}`));
 assert.equal(lines.at(-2),`Backup: ${archive}`);
 assert.equal(lines.at(-1),`To go back to v1.2.3, with the data of the backup taken at ${utc(takenAt)}: gtmworks restore '${archive}' --version v1.2.3`);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.10.0/install.sh'),'utf8'));
 // No source archive: only the two release files are downloaded.
 assert.deepEqual(m.curl().split('\n').filter(url=>/download/.test(url)).map(url=>url.split('/').slice(-2).join('/')),['v1.10.0/docker-compose.install.yml','v1.10.0/install.sh']);
 // Already on it: nothing to update, nothing backed up.
 m.clear();
 const same=m.gtmworks(['update']);
 ok(same);
 assert.match(same.stdout,/already runs/);
 assert.deepEqual(m.installer(),[]);
});

// #437: the command an install keeps is the get.sh of the build it runs, so a command added later reaches it on update.
const olderCommand=getText.replace(/^ +elif \[ "\$operation" = sign-in \][^\n]*\n/m,'');
test('gtmworks update replaces an older gtmworks command with the one the new release carries', t => {
 assert.notEqual(olderCommand,getText,'the older copy knows no sign-in');
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 writeFileSync(join(m.dir,'gtmworks.sh'),olderCommand);
 assert.match(m.gtmworks(['sign-in','claude']).stderr,/^Unexpected argument: claude$/m);
 ok(m.gtmworks(['update']));
 assert.equal(m.file('gtmworks.sh'),getText);
 const signIn=m.gtmworks(['sign-in','claude']);
 assert.equal(signIn.status,2);
 assert.match(signIn.stderr,/^gtmworks sign-in claude needs --company <id-or-name>\.$/m);
 // Already on the latest release: the command is still made to match it.
 writeFileSync(join(m.dir,'gtmworks.sh'),olderCommand);
 ok(m.gtmworks(['update']));
 assert.equal(m.file('gtmworks.sh'),getText);
});

test('a release image without its get.sh: the command comes from the release tag, or main for a main build', t => {
 const m=machine(t);
 writeFileSync(join(m.env.FIXTURE,'raw/v1.2.3'),getText+'# v1.2.3\n');
 ok(m.line(['--version','v1.2.3'],{extra:{IMAGE_WITHOUT_GET:'1'}}));
 assert.match(m.curl(),new RegExp(`^https://raw\\.githubusercontent\\.com/${repo}/v1\\.2\\.3/scripts/get\\.sh$`,'m'));
 assert.equal(m.file('gtmworks.sh'),getText+'# v1.2.3\n');
 m.clear();
 ok(m.gtmworks(['update','--channel','main'],{extra:{IMAGE_WITHOUT_GET:'1'}}));
 assert.match(m.curl(),new RegExp(`^https://raw\\.githubusercontent\\.com/${repo}/main/scripts/get\\.sh$`,'m'));
 assert.equal(m.file('gtmworks.sh'),getText);
});

// The archives gtmworks named in a backups folder, newest first, as get.sh's backup_archives lists them.
const archivesIn=backups=>readdirSync(backups).filter(name=>/^gtmworks-\d{8}T\d{6}Z-\d+\.tgz$/.test(name)).sort().reverse();
// An archive name of $offset hours ago, as the real installer names one (gtmworks-<UTC time>Z-<pid>.tgz).
const archiveAt=(hours,pid=1)=>`gtmworks-${new Date(Date.now()-hours*3600000).toISOString().replace(/[-:]/g,'').slice(0,15)}Z-${pid}.tgz`;
// Fifteen archives one every five hours, as the server's folder held on 2026-12-17 (#3676), a file the owner put there,
// and a renamed copy, which starts like an archive but whose suffix is not the process id gtmworks wrote.
const fifteenArchives=m=>{
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const old=Array.from({length:15},(_,i)=>archiveAt(5*(i+1)));
 for(const name of old) writeFileSync(join(backups,name),'old');
 writeFileSync(join(backups,'notes.txt'),'mine');
 const renamed=`${archiveAt(200).slice(0,-4)}-manual-copy.tgz`;
 writeFileSync(join(backups,renamed),'mine');
 return {backups,old,renamed};
};

test('every update backup keeps the newest three archives gtmworks named, whatever the free space, and leaves other files alone', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old,renamed}=fifteenArchives(m);
 const made=archiveAt(0,4242);
 ok(m.gtmworks(['update'],{extra:{BACKUP_NAME:made}}));
 // The disk has room (no df stand-in answers short), and still only three stay: the one just made and the two newest.
 assert.deepEqual(archivesIn(backups),[made,old[0],old[1]]);
 assert.ok(existsSync(join(backups,'notes.txt')),'a file gtmworks did not make is untouched');
 assert.ok(existsSync(join(backups,renamed)),'a renamed copy is not pruned');
});

test('the number of archives kept is the install setting GTMWORKS_BACKUP_KEEP, and never fewer than one', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 writeFileSync(join(m.dir,'.env.install'),`${m.file('.env.install')}GTMWORKS_BACKUP_KEEP=5\n`);
 const made=archiveAt(0,4242);
 ok(m.gtmworks(['update'],{extra:{BACKUP_NAME:made}}));
 assert.deepEqual(archivesIn(backups),[made,...old.slice(0,4)]);
 // A count of none would remove the archive just made: gtmworks keeps one and says why.
 writeFileSync(join(m.dir,'.env.install'),m.file('.env.install').replace(/^GTMWORKS_BACKUP_KEEP=5$/m,'GTMWORKS_BACKUP_KEEP=0'));
 const next=archiveAt(-1,4243);
 const backup=m.gtmworks(['backup'],{extra:{BACKUP_NAME:next}});
 ok(backup);
 assert.match(backup.stderr,/The setting GTMWORKS_BACKUP_KEEP in .*\.env\.install keeps no archive, so gtmworks keeps 1\./);
 assert.deepEqual(archivesIn(backups),[next]);
});

test('a backup clears what runs that were cut off left, and the files of main builds older than two weeks', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const days=(/** @type {number} */ count)=>new Date(Date.now()-count*86400000);
 const made=(/** @type {string} */ path,/** @type {number} */ age)=>{ const at=join(m.dir,path); if(path.endsWith('/')) { mkdirSync(at,{recursive:true}); writeFileSync(join(at,'install.sh'),''); } else { mkdirSync(join(at,'..'),{recursive:true}); writeFileSync(at,''); } utimesSync(at,days(age),days(age)); };
 const gone=['.gtmworks-download.aB3dE9/','.gtmworks-eligibility.xYz012/','backups/database-20260101T000000Z-7.dump.part',`.gtmworks-main/${hex('1')}/`];
 const stays=['.gtmworks-download.mine/','backups/database-20260101T000000Z-7.dump','backups/mine.dump.part'];
 const young=['.gtmworks-download.now123/',`.gtmworks-main/${hex('2')}/`];
 for(const path of [...gone,...stays]) made(path,20);
 for(const path of young) made(path,0.5);
 ok(m.gtmworks(['update']));
 for(const path of gone) assert.equal(existsSync(join(m.dir,path)),false,`${path} goes`);
 for(const path of [...stays,...young]) assert.equal(existsSync(join(m.dir,path)),true,`${path} stays`);
});

test('a failed backup removes no archive', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 const failed=m.gtmworks(['update'],{extra:{BACKUP_LEFT_STOPPED:'1'}});
 assert.equal(failed.status,1,failed.stdout);
 assert.deepEqual(archivesIn(backups),old,'every archive stays when the backup fails');
 const failedBackup=m.gtmworks(['backup'],{extra:{BACKUP_LEFT_STOPPED:'1'}});
 assert.equal(failedBackup.status,1,failedBackup.stdout);
 assert.deepEqual(archivesIn(backups),old,'gtmworks backup that fails removes nothing either');
});

test('gtmworks backup keeps the fixed number in backups/, and never prunes a destination a person names', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 const elsewhere=join(m.root,'elsewhere');
 mkdirSync(elsewhere,{recursive:true});
 for(const name of old) writeFileSync(join(elsewhere,name),'old');
 ok(m.gtmworks(['backup',elsewhere],{extra:{BACKUP_NAME:archiveAt(0,4241)}}));
 assert.equal(archivesIn(elsewhere).length,16,'a destination a person names keeps every archive');
 assert.deepEqual(archivesIn(backups),old,'a backup elsewhere does not prune backups/');
 // The archive the backup made stays even when its name sorts older than the three newest (a clock set back).
 const made=archiveAt(100,4242);
 ok(m.gtmworks(['backup'],{extra:{BACKUP_NAME:made}}));
 assert.deepEqual(archivesIn(backups).sort(),[old[0],old[1],old[2],made].sort());
});

test('a restore keeps the archive it names and the safety backup it made, beside the newest three', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const {backups,old}=fifteenArchives(m);
 const restoring=old[10];
 const made=archiveAt(0,4242);
 ok(m.gtmworks(['restore',join(backups,restoring),'--version','v1.2.3','--yes'],{extra:{BACKUP_NAME:made}}));
 assert.deepEqual(archivesIn(backups),[made,old[0],old[1],restoring]);
});

test('a backup with less than twice the last archive free stops before changing anything', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const today=new Date().toISOString().slice(0,10).replaceAll('-','');
 writeFileSync(join(backups,`gtmworks-${today}T000000Z-1.tgz`),Buffer.alloc(1024*1024));
 // The backup disk has room, but the archive is written in the install folder first, which has none: the update must
 // still refuse before anything stops.
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\necho "Filesystem 1024-blocks Used Available Capacity Mounted on"\ncase "$2" in */backups) echo "fake 1000000 1 100000 1% /";; *) echo "fake 1000000 1 0 100% /";; esac\n',{mode:0o755});
 m.clear();
 const failed=m.gtmworks(['update']);
 assert.equal(failed.status,1,failed.stdout);
 assert.match(failed.stderr,/Not enough free space in .*\/backups for the backup: it needs about 2097152 bytes/);
 assert.match(failed.stderr,/Nothing was changed\./);
 assert.deepEqual(m.installer(),[],'no backup and no update ran');
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(backups,`gtmworks-${today}T000000Z-1.tgz`)),true,'the last archive stays');
});

test('a restore keeps the old archive it names, even through a symlink, when the backup prunes for space', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const day=offset=>new Date(Date.now()-offset*86400000).toISOString().slice(0,10).replaceAll('-','');
 // Twelve older archives: the three newest survive retention, so the oldest would be pruned.
 for(let age=10;age<=21;age++) writeFileSync(join(backups,`gtmworks-${day(age)}T000000Z-100.tgz`),'old');
 const target=join(backups,`gtmworks-${day(21)}T000000Z-100.tgz`);
 const restoring=join(backups,'latest.tgz');
 symlinkSync(target,restoring);
 // No free space: the restore's own safety backup prunes first, and the archive it is restoring is old enough to go.
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1024-blocks Used Available Capacity Mounted on\\nfake 1000000 1 0 100%% /\\n"\n',{mode:0o755});
 m.clear();
 const failed=m.gtmworks(['restore',restoring,'--version','v1.2.3','--yes']);
 assert.equal(failed.status,1,failed.stdout);
 assert.match(failed.stderr,/Not enough free space in .*\/backups/);
 assert.equal(existsSync(target),true,'the archive the restore names through its symlink is never pruned');
 assert.equal(existsSync(join(backups,`gtmworks-${day(20)}T000000Z-100.tgz`)),false,'an older archive outside retention is pruned');
 assert.deepEqual(m.installer(),[],'no backup and no restore ran');
});

test('a space check that cannot read one folder skips instead of pruning and refusing', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const backups=join(m.dir,'backups');
 mkdirSync(backups,{recursive:true});
 const today=new Date().toISOString().slice(0,10).replaceAll('-','');
 writeFileSync(join(backups,`gtmworks-${today}T000000Z-1.tgz`),'old');
 // The backup folder answers nothing (a stale network mount), the install folder answers zero: one unreadable value
 // skips the check rather than pruning and then refusing with an empty size.
 writeFileSync(join(m.root,'bin/df'),'#!/bin/sh\ncase "$2" in */backups) echo "df: stale mount" >&2; exit 1;; *) echo "Filesystem 1024-blocks Used Available Capacity Mounted on"; echo "fake 1000000 1 0 100% /";; esac\n',{mode:0o755});
 m.clear();
 const updated=m.gtmworks(['update']);
 ok(updated);
 assert.doesNotMatch(updated.stderr,/integer expression expected/);
 assert.doesNotMatch(updated.stderr,/Not enough free space/);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${backups}`,`${hex('c')} update`]);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
});

test('a fetched command that is not the gtmworks installer is refused before anything changes, and the old copy stays', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 writeFileSync(join(m.env.FIXTURE,'get',hex('c')),'<html>Not Found</html>\n');
 const kept=m.file('gtmworks.sh');
 m.clear();
 const refused=m.gtmworks(['update']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/^The gtmworks command of gtmworks v1\.10\.0 is not the gtmworks installer\. Nothing was changed\.$/m);
 assert.equal(m.file('gtmworks.sh'),kept);
 assert.deepEqual(m.installer(),[]);
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.deepEqual(readdirSync(m.dir).filter(name=>/^gtmworks\.sh\.|\.gtmworks-download/.test(name)),[]);
});

test('gtmworks restore --version leaves the command of the release it went back to', t => {
 const m=machine(t);
 ok(m.line());
 const archive=join(m.root,'old.tgz');
 writeFileSync(archive,'archive');
 const older=getText+'# v1.2.3\n';
 writeFileSync(join(m.env.FIXTURE,'get',hex('a')),older);
 ok(m.gtmworks(['restore',archive,'--version','v1.2.3','--yes']));
 assert.equal(m.file('gtmworks.sh'),older);
});

test('gtmworks update --no-backup with no new migration goes back with an update, and takes no backup', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.3.0']));
 m.clear();
 const updated=m.gtmworks(['update','--version','v1.3.1','--no-backup']);
 ok(updated);
 assert.deepEqual(m.installer(),[`${hex('d')} update`]);
 assert.doesNotMatch(updated.stdout,/^Backup:/m);
 assert.equal(updated.stdout.trim().split('\n').at(-1),'To go back to v1.3.0: gtmworks update --version v1.3.0');
});

test('a second gtmworks update on this machine exits non-zero, says another update is running and changes nothing', async t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const files=['install.sh','docker-compose.install.yml','.env.install','.install-release','.gtmworks-version'];
 const before=files.map(name=>m.file(name));
 const archive=join(m.home,'backups/old.tgz');
 mkdirSync(join(m.home,'backups'),{recursive:true});
 writeFileSync(archive,'archive');
 // One update holds the machine's lock: the next one stops before it changes anything, whichever command it is.
 const lockFile=join(m.home,'.local/state/gtmworks/update.lock');
 const holder=spawn('sh',['-c',`exec 9>'${lockFile}'; flock -n 9 || exit 1; echo held; exec sleep 60`]);
 t.after(()=>holder.kill('SIGKILL'));
 await new Promise(resolve=>holder.stdout.once('data',resolve));
 for(const args of [['update'],['update','--no-backup'],['install'],['restore',archive,'--version','v1.3.0','--yes']]) {
  m.clear();
  const refused=m.gtmworks(args);
  assert.equal(refused.status,1,args.join(' '));
  assert.match(refused.stderr,/^Another gtmworks update, or the nightly backup, is running on this machine: wait for it to finish, then run this again\. Nothing was changed\.$/m,args.join(' '));
  assert.deepEqual(m.installer(),[],args.join(' '));
  assert.doesNotMatch(m.docker(),/^pull /m,args.join(' '));
  assert.deepEqual(files.map(name=>m.file(name)),before,args.join(' '));
 }
 // Once its holder is gone the lock is free, and the update it held up goes through.
 holder.kill('SIGKILL');
 await new Promise(resolve=>holder.once('exit',resolve));
 m.clear();
 const updated=m.gtmworks(['update','--version','v1.3.1']);
 ok(updated);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('d')} update`]);
});

test('gtmworks update refuses a release older than the data and changes nothing', t => {
 const m=machine(t);
 ok(m.line());
 const before=['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name));
 m.clear();
 const refused=m.gtmworks(['update','--version','v1.3.0']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/gtmworks v1\.3\.0 is older than the data in .*: a later release applied migrations that v1\.3\.0 does not carry \(003\.sql\)\. Nothing was changed\./);
 assert.match(refused.stderr,/gtmworks restore <archive> --version v1\.3\.0/);
 assert.deepEqual(m.installer(),[],'no backup and no update ran');
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name)),before);
 assert.deepEqual(readdirSync(m.dir).filter(name=>name.startsWith('.gtmworks-download')||name==='backups'),[]);
});

test('a release older than a Plan board Add-on migration the data applied is refused, so going back takes the backup (#1790)', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.3.2']));
 // The Plan board ran its own migrations after the install: the data is newer than v1.3.1's Add-on, whose image does not
 // carry 0014, though the two releases' own migrations are the same (#1790).
 writeFileSync(m.env.ADDON_FILE,'0001_boards.sql\n0014_files.sql\n');
 const before=['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name));
 m.clear();
 const refused=m.gtmworks(['update','--version','v1.3.1']);
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/gtmworks v1\.3\.1 is older than the data in .*: a later release applied migrations that v1\.3\.1 does not carry \(plan-board\/0014_files\.sql\)\. Nothing was changed\./);
 assert.match(refused.stderr,/gtmworks restore <archive> --version v1\.3\.1/);
 assert.deepEqual(m.installer(),[],'no backup and no update ran');
 assert.deepEqual(['install.sh','docker-compose.install.yml','.install-release','.gtmworks-version','.env.install'].map(name=>m.file(name)),before);
});

test('a failed update puts the previous release back when its migrations rolled back, and exits non-zero', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const failed=m.gtmworks(['update','--version','v1.3.0'],{extra:{FAIL_REF:ref('v1.3.0')}});
 assert.equal(failed.status,3,failed.stderr);
 assert.match(failed.stdout,/Applying migration: 999_failure\.sql/);
 assert.deepEqual(m.installer(),[`${hex('a')} backup ${join(m.dir,'backups')}`,`${hex('b')} update`,`${hex('a')} update`]);
 assert.match(failed.stderr,/gtmworks v1\.2\.3 keeps serving, on its own files again\./);
 assert.match(failed.stderr,/^Backup: .*gtmworks-test\.tgz$/m);
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.2.3/install.sh'),'utf8'));
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false,'a confirmed rollback leaves no update to finish');
 // Migrations that were applied before the failure stay with the files they belong to.
 m.clear();
 const applied=m.gtmworks(['update','--version','v1.3.0','--no-backup'],{extra:{FAIL_REF:ref('v1.3.0'),FAIL_AFTER_MIGRATE:'1'}});
 assert.equal(applied.status,3);
 assert.deepEqual(m.installer(),[`${hex('b')} update`]);
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.3.0/install.sh'),'utf8'));
 // The data may now be v1.3.0's: the install is recorded as v1.3.0, so the advised command finishes v1.3.0 and never
 // puts v1.2.3 back on it.
 assert.equal(m.file('.gtmworks-version'),'v1.3.0\n');
 const advised=applied.stderr.match(/run (gtmworks [^\n]*?) to finish it\./);
 assert.ok(advised,applied.stderr);
 m.clear();
 const finished=m.gtmworks(advised[1].split(' ').slice(1));
 ok(finished,advised[1]);
 assert.match(finished.stdout,/^Repairing gtmworks v1\.3\.0 in /m);
 assert.deepEqual(m.installer(),[`${hex('b')} `]);
 assert.equal(m.file('.install-release'),`${ref('v1.3.0')}\n`);
 assert.equal(m.file('.gtmworks-version'),'v1.3.0\n');
 // Files that are not the running release's are repaired before any update.
 m.clear();
 rmSync(join(m.dir,'.install-release'));
 const unfinished=m.gtmworks(['update']);
 assert.equal(unfinished.status,1);
 assert.match(unfinished.stderr,/an install or update did not finish\. Repair it first with: gtmworks install/);
 assert.deepEqual(m.installer(),[]);
});

// An update run once with sudo ended well, and from then on the install's own user could read neither the release it runs nor
// its compose file: the updater and the nightly backup stopped without a word.
test('a command run as another user is refused before it changes anything, and what an earlier one took is given back', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 const mine=String(process.getuid()),bin=m.env.PATH.split(':')[0];
 // The machine as another user sees it, and one file of the install that is another user's.
 writeFileSync(join(bin,'id'),`#!/bin/sh\ncase "$*" in -u) echo "\${AS:-${mine}}";; -nu) [ -z "\${AS:-}" ] && echo keeper || echo root;; "-nu ${mine}") echo keeper;; *) echo 1000;; esac\n`,{mode:0o755});
 writeFileSync(join(bin,'stat'),`#!/bin/sh\n${join(tools,'stat')} "$@"; status=$?\ncase "$*" in *install.sh*) [ -z "\${TAKEN:-}" ] || echo 4242;; esac\nexit $status\n`,{mode:0o755});
 for(const [args,again] of [[['update','--version','v1.3.0'],'gtmworks update --version v1.3.0'],[['backup'],'gtmworks backup'],[['updater'],'gtmworks updater'],[['install'],'gtmworks install']]) {
  m.clear();
  const refused=m.gtmworks(args,{extra:{AS:'4242'}});
  assert.equal(refused.status,1,args.join(' '));
  assert.match(refused.stderr,/belongs to keeper, and this command was run as root\. It would leave files that keeper cannot read, .* Nothing was changed\./);
  assert.ok(refused.stderr.endsWith(`Run it as keeper: sudo -iu keeper ${again}\n`),refused.stderr);
  assert.deepEqual(m.installer(),[]); assert.doesNotMatch(m.docker(),/^(run|pull|volume)/m);
 }
 m.clear();
 const line=m.line(['--version','v1.2.3'],{extra:{AS:'4242'}});
 assert.equal(line.status,1); assert.match(line.stderr,/Run it as keeper: sudo -iu keeper gtmworks install$/m); assert.deepEqual(m.installer(),[]);
 // The updater's own run gives them back, and never what a Company's work disk holds.
 m.clear();
 const given=m.gtmworks(['updater'],{extra:{TAKEN:'1'}});
 ok(given);
 assert.match(given.stdout,/^Some files of the install in .* belonged to another user, as a command run with sudo leaves them: they are keeper's again\.$/m);
 const helper=m.docker().split('\n').filter(one=>one.includes(' find /install '));
 assert.equal(helper.length,1);
 assert.match(helper[0],/^run --rm -v \S+:\/install alpine:3\.21@sha256:[a-f0-9]{64} find /);
 assert.equal(helper[0].slice(helper[0].indexOf(' find ')+1),`find /install -xdev ( -path /install/.work-disks/*/fs -o -path /install/.install-lock ) -prune -o ! -user ${mine} -exec chown -h ${mine}:1000 {} +`);
 m.clear();
 ok(m.gtmworks(['updater']));
 assert.doesNotMatch(m.docker(),/ find \/install /);
});

test('an update whose release came up whole keeps it when a later step fails, with a new migration or none', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 // The database takes nothing new here, which once read as a release whose migrations rolled back: it was put back.
 for(const [from,to] of [['v1.2.3','v1.3.0'],['v1.3.0','v1.10.0']]) {
  writeFileSync(m.env.DB_FILE,readFileSync(join(m.env.FIXTURE,'migrations',ref(to).split(':').at(-1)),'utf8'));
  m.clear();
  const late=m.gtmworks(['update','--version',to],{extra:{LATE_FAIL_REF:ref(to)}});
  assert.equal(late.status,5,late.stderr);
  assert.deepEqual(m.installer().slice(1).map(line=>line.split(' ')[1]),['update'],`${from} is not put back`);
  assert.match(late.stderr,new RegExp(`^gtmworks ${to.replaceAll('.','\\.')} is running: .* A later step of its update stopped \\(exit 5, above\\): run gtmworks install`,'m'));
  assert.equal(m.file('.install-release'),`${ref(to)}\n`);
  assert.equal(m.file('.gtmworks-version'),`${to}\n`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false);
 }
});

test('when putting the previous release back does not finish, gtmworks install restores it on its own files', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const failed=m.gtmworks(['update','--version','v1.3.0'],{extra:{FAIL_REF:ref('v1.3.0'),PUT_BACK_FAIL_REF:ref('v1.2.3')}});
 assert.equal(failed.status,3);
 assert.match(failed.stderr,/api\/health returned 503\n[^]*Putting the previous release's files back did not finish: run gtmworks install\./);
 // The record still names v1.2.3, no update is pending, and the files are v1.2.3's; only .install-release is gone.
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending'))||existsSync(join(m.dir,'.gtmworks-pending.d')),false);
 assert.equal(m.file('install.sh'),readFileSync(join(m.env.FIXTURE,'v1.2.3/install.sh'),'utf8'));
 assert.equal(m.file('.install-release'),'');
 m.clear();
 const repaired=m.gtmworks(['install']);
 ok(repaired);
 assert.match(repaired.stdout,/^Repairing gtmworks v1\.2\.3 in /m);
 assert.deepEqual(m.installer(),[`${hex('a')} `]);
 assert.equal(m.file('.install-release'),`${ref('v1.2.3')}\n`);
});

test('an update the machine stopped right after its migrations is finished by gtmworks install', t => {
 const m=machine(t);
 ok(m.line(['--version','v1.2.3']));
 m.clear();
 const stopped=m.gtmworks(['update'],{extra:{DIE_REF:ref('v1.10.0')}});
 assert.equal(stopped.signal,'SIGKILL',stopped.stderr);
 // The record still names v1.2.3; the data is v1.10.0's; .install-release is gone.
 assert.equal(m.file('.gtmworks-version'),'v1.2.3\n');
 assert.equal(m.file('.install-release'),'');
 // The installer was cut off too: its lock file stays, held by no process, so it cannot block the next run.
 assert.equal(existsSync(join(m.dir,'.install.lock')),true,'the killed installer left its lock file');
 const update=m.gtmworks(['update']);
 assert.equal(update.status,1);
 assert.match(update.stderr,/Repair it first with: gtmworks install/);
 const status=m.gtmworks(['status']);
 assert.match(status.stdout,/An update to gtmworks v1\.10\.0 did not finish: run gtmworks install to finish it\./);
 m.clear();
 const finished=m.gtmworks(['install']);
 ok(finished);
 assert.match(finished.stdout,/^Finishing the update of .* to gtmworks v1\.10\.0, which did not finish; its keys and data are kept\.$/m);
 assert.doesNotMatch(finished.stderr,/Another install is running|Taking over/);
 assert.equal(existsSync(join(m.dir,'.install-lock')),false);
 assert.deepEqual(m.installer(),[`${hex('c')} `]);
 assert.equal(m.file('.install-release'),`${ref('v1.10.0')}\n`);
 assert.equal(m.file('.gtmworks-version'),'v1.10.0\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending')),false);
});

test('a first install the machine stopped in is finished with the build it began with, not one chosen again now', t => {
 const m=machine(t);
 // The target and its two files are recorded before the installer runs, so a first install cut off after its migrations
 // is finished from them, even after main has moved on.
 const stopped=m.line(['--channel','main'],{extra:{DIE_REF:mainRef}});
 assert.equal(stopped.signal,'SIGKILL',stopped.stderr);
 assert.equal(m.file('.gtmworks-version'),'','the installer stopped before it could be recorded after the run');
 assert.equal(m.file('.gtmworks-pending'),`main@sha256:${mainHex}\n`);
 // Nothing was ever installed here, so nothing speaks of an update.
 const status=m.gtmworks(['status']).stdout;
 assert.match(status,/^The install of gtmworks main@sha256:[a-f0-9]+ did not finish: run gtmworks install to finish it\.$/m);
 assert.doesNotMatch(status,/An update to/);
 assert.equal(m.file('.gtmworks-pending.d/install.sh'),readFileSync(join(m.env.FIXTURE,'template-install.sh'),'utf8').replaceAll('@REF@',mainRef).replaceAll('@SANDBOX@',mainSandboxRef).replaceAll('@ALPINE@',alpineRef));
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 m.clear();
 const finished=m.line([],{extra:{MAIN_HEX:newer}});
 ok(finished);
 assert.match(finished.stdout,/^Finishing the install of gtmworks main@sha256:[a-f0-9]+ in .*, which did not finish/m);
 assert.deepEqual(m.installer(),[`${mainHex} `],'the build it began with ran, not the one main names now');
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 assert.equal(existsSync(join(m.dir,'.gtmworks-pending'))||existsSync(join(m.dir,'.gtmworks-pending.d')),false);
});

// #3503: on the designated automatic main install, the host updater asks the published pair's eligibility decision
// before an automatic update, holds an unsafe decision with its reason and without a failure pause, re-evaluates on the
// next run, and revalidates the proof under the update lock. Unknown hosts keep their existing updater path.
const designatedMachine = t => {
 const m=machine(t);
 ok(m.line(['--channel','main']));
 const state=join(m.home,'.local/state/gtmworks');
 mkdirSync(state,{recursive:true});
 let machineId='test-host';
 try { machineId=readFileSync('/etc/machine-id','utf8').trim(); } catch { /* a machine without one */ }
 writeFileSync(join(state,'designated-main'),`schema=1\ninstall=${realpathSync(m.dir)}\nhost=${machineId}\n`);
 const files=join(m.root,'eligibility');
 mkdirSync(files,{recursive:true});
 for(const name of ['current','current-addon','target','target-addon']) writeFileSync(join(files,`${name}.json`),'{"schema":1}\n');
 return {m,files,decision:join(files,'decision.json'),revalidate:join(files,'revalidate.json')};
};
const decisionJson = (eligible, code, reason) => `${JSON.stringify({schema:1,decision:eligible?'eligible':'hold',eligible,code,reason,proof:eligible?'sha256:'+'a'.repeat(64):'',targetRef:`ghcr.io/${repo}:main@sha256:${'9'.repeat(64)}`},null,2)}\n`;
const revalidateJson = (ok, code, reason) => `${JSON.stringify({ok,code,reason},null,2)}\n`;

test('the designated automatic main install holds an unsafe decision with its reason and re-evaluates to update when it becomes eligible', t => {
 const {m,files,decision,revalidate}=designatedMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 const extra={
  MAIN_HEX:newer,
  CURRENT_RELEASE:mainRef,
  TARGET_REF:`ghcr.io/${repo}:main@sha256:${newer}`,
  CURRENT_APP_ID:`sha256:${mainHex}`,
  TARGET_APP_ID:`sha256:${newer}`,
  CURRENT_ADDON_ID:`sha256:${mainAddonHex}`,
  TARGET_ADDON_ID:`sha256:${mainAddonHex}`,
  CURRENT_ARTIFACT_FILE:join(files,'current.json'),
  CURRENT_ADDON_ARTIFACT_FILE:join(files,'current-addon.json'),
  TARGET_ARTIFACT_FILE:join(files,'target.json'),
  TARGET_ADDON_ARTIFACT_FILE:join(files,'target-addon.json'),
  DECISION_FILE:decision,
  REVALIDATE_FILE:revalidate,
  DECISION_INPUT_LOG:join(files,'decision-input.log'),
  REVALIDATE_INPUT_LOG:join(files,'revalidate-input.log'),
 };
 writeFileSync(decision,decisionJson(false,'worker-changed','the worker changed between the running and target pair'));
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 m.freeze();
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const held=m.gtmworks(['updater'],{extra});
 ok(held,held.stdout+held.stderr);
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'a held decision switches nothing');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update is held: the worker changed between the running and target pair \(worker-changed\)\.$/m);
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')),'a held update stays due');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a held decision is not a failure pause');
 assert.equal(JSON.parse(readFileSync(join(m.dir,'.gtmworks-eligibility.json'),'utf8')).code,'worker-changed');
 // Evidence returns: the next run decides eligible and updates, passing the proof through revalidation under the lock.
 writeFileSync(decision,decisionJson(true,'eligible','the published pair is a proven presentation-only delta with compatible rollback'));
 m.clear(); m.clearUpdates();
 const updated=m.gtmworks(['updater'],{extra});
 ok(updated,updated.stdout+updated.stderr+m.file('.gtmworks-updater.log'));
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[`${newer} update`]);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
 assert.equal(JSON.parse(readFileSync(join(m.dir,'.gtmworks-eligibility.json'),'utf8')).eligible,true);
 assert.match(readFileSync(join(files,'revalidate-input.log'),'utf8'),/"proofId":"sha256:a{64}"/);
 assert.match(readFileSync(join(files,'decision-input.log'),'utf8'),/"designation":\{"markerText":"schema=1/);
});

test('the designated automatic main install holds even at the aged 04:00 fallback, and a failed revalidation waits without a pause', t => {
 const {m,files,decision,revalidate}=designatedMachine(t);
 const newer=hex('9');
 const extra={
  MAIN_HEX:newer,
  CURRENT_RELEASE:mainRef,
  TARGET_REF:`ghcr.io/${repo}:main@sha256:${newer}`,
  CURRENT_APP_ID:`sha256:${mainHex}`,
  TARGET_APP_ID:`sha256:${newer}`,
  CURRENT_ADDON_ID:`sha256:${mainAddonHex}`,
  TARGET_ADDON_ID:`sha256:${mainAddonHex}`,
  CURRENT_ARTIFACT_FILE:join(files,'current.json'),
  CURRENT_ADDON_ARTIFACT_FILE:join(files,'current-addon.json'),
  TARGET_ARTIFACT_FILE:join(files,'target.json'),
  TARGET_ADDON_ARTIFACT_FILE:join(files,'target-addon.json'),
  DECISION_FILE:decision,
  REVALIDATE_FILE:revalidate,
 };
 const hour=m.hour();
 writeFileSync(decision,decisionJson(false,'worker-changed','the worker changed between the running and target pair'));
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 m.freeze();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()-25*3600}\n`);
 m.setRow('button=t auto=t state=idle used=900');
 m.idle();
 m.clear(); m.clearUpdates();
 const fallback=m.gtmworks(['updater'],{extra:{...extra,GTMWORKS_UPDATE_FALLBACK_HOUR:hour}});
 ok(fallback,fallback.stdout+fallback.stderr);
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'the aged fallback does not bypass an unsafe decision');
 assert.match(m.file('.gtmworks-updater.log'),/^The automatic update is held: the worker changed between the running and target pair \(worker-changed\)\.$/m);
 // Eligible decision but a stale proof at revalidation: nothing is switched, no failure pause, stays due.
 writeFileSync(decision,decisionJson(true,'eligible','the published pair is a proven presentation-only delta with compatible rollback'));
 writeFileSync(revalidate,revalidateJson(false,'stale-callback','the proof does not belong to this updater callback'));
 m.setRow('button=t auto=t state=idle used=7200');
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const waited=m.gtmworks(['updater'],{extra});
 ok(waited,waited.stdout+waited.stderr);
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'a stale proof switches nothing');
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false,'a revalidation hold is not a failure pause');
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')),'the update stays due after a revalidation hold');
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: the proof does not belong to this updater callback\. Nothing was switched/);
 // A proof that goes stale while the backup is taken waits with that backup, and the next try uses it (#4451).
 const eligible=revalidateJson(true,'ok','the proof still matches the running pair and target artifacts');
 const stale=join(files,'stale.json');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 writeFileSync(stale,revalidateJson(false,'stale-callback','the proof does not belong to this updater callback'));
 writeFileSync(revalidate,eligible);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra:{...extra,AT_BACKUP:`cp '${stale}' '${revalidate}'`}}));
 assert.deepEqual(m.steps(),['backup']);
 writeFileSync(revalidate,eligible);
 m.clear(); m.clearUpdates();
 ok(m.gtmworks(['updater'],{extra}));
 assert.deepEqual(m.steps(),['update'],'no second backup');
});

// #3504: the held private warm-up and atomic rollback on the designated automatic main install. Activation is held
// by the private warm-switch marker (no command writes it); every fixture below is bounded and uses the fake Docker
// and real local helper code, with the outcome judged by the route, the journal, the installation and the row.
const activateWarm = m => {
 const state=join(m.home,'.local/state/gtmworks');
 mkdirSync(state,{recursive:true});
 let machineId='test-host';
 try { machineId=readFileSync('/etc/machine-id','utf8').trim(); } catch { /* a machine without one */ }
 writeFileSync(join(state,'warm-switch'),`schema=1\ninstall=${realpathSync(m.dir)}\nhost=${machineId}\n`);
};
const warmMachine = t => {
 const d=designatedMachine(t);
 activateWarm(d.m);
 mkdirSync(join(d.m.dir,'scripts'),{recursive:true});
 writeFileSync(join(d.m.dir,'scripts/install-nginx.conf'),readFileSync('scripts/install-nginx.conf','utf8'));
 return d;
};
const warmExtra = (files, decision, revalidate, newer) => ({
 MAIN_HEX:newer,
 CURRENT_RELEASE:mainRef,
 TARGET_REF:`ghcr.io/${repo}:main@sha256:${newer}`,
 CURRENT_APP_ID:`sha256:${mainHex}`,
 TARGET_APP_ID:`sha256:${newer}`,
 CURRENT_ADDON_ID:`sha256:${mainAddonHex}`,
 TARGET_ADDON_ID:`sha256:${mainAddonHex}`,
 CURRENT_ARTIFACT_FILE:join(files,'current.json'),
 CURRENT_ADDON_ARTIFACT_FILE:join(files,'current-addon.json'),
 TARGET_ARTIFACT_FILE:join(files,'target.json'),
 TARGET_ADDON_ARTIFACT_FILE:join(files,'target-addon.json'),
 DECISION_FILE:decision,
 REVALIDATE_FILE:revalidate,
 GTMWORKS_WARM_PROBE_WAIT:'0',
 GTMWORKS_WARM_VERIFY_WAIT:'0',
 GTMWORKS_WARM_MEM_MB:'2048',
 GTMWORKS_WARM_DISK_MB:'4096',
 SWITCH_SCRIPT:resolve('scripts/pages-switch.sh'),
});
const sessionsOf=m=>readFileSync(`${m.env.DB_FILE}.sessions`,'utf8').trim().split('\n');
const dueAuto = (m, extra={}) => {
 m.freeze();
 m.setRow('button=t auto=t state=idle used=7200');
 m.idle();
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 return extra;
};
const eligibleDecision = decision => writeFileSync(decision,decisionJson(true,'eligible','the published pair is a proven presentation-only delta with compatible rollback'));

test('the designated warm-up privately prepares the exact candidate, probes it as a Member, validates the route, commits the pair and blocks a third version (#3504)', t => {
 const {m,files,decision,revalidate}=warmMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 eligibleDecision(decision);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 const beforeRoute=m.file('scripts/install-nginx.conf');
 const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
 const run=m.gtmworks(['updater'],{extra});
 ok(run, run.stdout+run.stderr+m.file('.gtmworks-updater.log'));
 // Only the backup's installer ran; the running owner, worker, gateway and Engines were never recreated.
 assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],'the installer never replaced the serving pair');
 assert.ok(m.installer().includes(`${mainHex} backup ${join(m.dir,'backups')}`),'the backup preserves its protection: '+JSON.stringify(m.installer()));
 // The candidate started privately with the page role and no published port, probed before any route changed.
 const docker=m.docker();
 assert.match(docker,/run -d --name gtmworks-install-warm /);
 assert.match(docker,/run -d --name gtmworks-install-warm /);
 assert.match(docker,/run -d --name gtmworks-install-warm [^\n]*--env-file [^\n]*candidate\.env/);
 assert.match(m.file('.gtmworks-warm/candidate.env'),/^GTMWORKS_WEB_ROLE=page$/m);
 assert.doesNotMatch(docker,/run -d[^\n]*gtmworks-install-warm[^\n]*-p /);
 assert.match(docker,/exec -i gtmworks-install-warm node \/app\/scripts\/update-warmup-probe\.mjs http:\/\/127\.0\.0\.1:3000 gcandidate3504 acme true$/m);
 assert.match(docker,/exec -i gtmworks-install-warm node \/app\/scripts\/update-warmup-probe\.mjs http:\/\/gateway:8080 gcandidate3504 acme true$/m);
 // Signed in as an Administrator who is there already (#4544): a session opened and deleted around each check, and nothing else written.
 assert.deepEqual(sessionsOf(m),['open','gone','open','gone']);
 assert.doesNotMatch(docker,/the-cookie/);
 assert.match(docker,/compose --env-file \.env\.install -f docker-compose\.install\.yml exec -T gateway nginx -s reload/);
 assert.match(docker,/\/app\/scripts\/update-warmup\.mjs route \/base\.conf/);
 assert.match(docker,/\/app\/scripts\/update-warmup\.mjs validate \/base\.conf \/pair\.conf/);
 // The committed route names both builds and keeps every stateful route on the owner.
 const pair=m.file('scripts/install-nginx.conf');
 assert.notEqual(pair,beforeRoute);
 assert.match(pair,/upstream pair_page \{ server gtmworks-install-warm:3000 max_fails=1 fail_timeout=10s; server web:3000 backup; \}/);
 assert.match(pair,/"gowner3504" web:3000;/);
 assert.match(pair,/"gcandidate3504" gtmworks-install-warm:3000;/);
 assert.match(pair,/location \/api\/ \{ set \$web web:3000; proxy_pass http:\/\/\$web; \}/);
 assert.match(pair,/proxy_buffering off;/);
 // The target files and record are committed only after verification; the journal is active; the backup is kept.
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
 assert.equal(m.file('.gtmworks-version'),'main\n');
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.match(m.file('.gtmworks-pair'),/^last_good_digest=sha256:[0-9a-f]{64}$/m);
 assert.match(m.file('.gtmworks-pair'),/^pair_digest=sha256:[0-9a-f]{64}$/m);
 assert.equal(m.file('.gtmworks-warm/last-good.conf'),beforeRoute);
 assert.ok(existsSync(join(m.dir,'backups/gtmworks-test.tgz')));
 assert.match(m.updates().join('\n'),/updated main@/);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
 // A third version is held (and stays due, no failure pause) while the pair is active.
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const blocked=m.gtmworks(['updater'],{extra:{...extra,PROBE_HEX:hex('8')}});
 ok(blocked, blocked.stdout+blocked.stderr+m.file('.gtmworks-updater.log'));
 assert.deepEqual(m.installer().filter(line=>/ update$/.test(line)),[],'no third version is warmed');
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: a verified warm-up pair is still active/);
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
});

test('a warm-up whose candidate fails its private probes or exposes a port leaves verified A serving and pauses one failure (#3504)', t => {
 for(const [label,extraFault] of [['failed probe',{WARM_PROBE_FAIL:'1'}],['public port',{WARM_PUBLIC_PORT:'1'}],['audit change',{WARM_CHANGE_FINGERPRINT:'1'}]]) {
  const {m,files,decision,revalidate}=warmMachine(t);
  const newer=hex('9');
  writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
  eligibleDecision(decision);
  writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
  const beforeRoute=m.file('scripts/install-nginx.conf');
  const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
  const marker=join(m.root,'fingerprint-changed');
  const run=m.gtmworks(['updater'],{extra:{...extra,...extraFault,...(label==='audit change'?{WARM_FINGERPRINT_MARKER:marker}:{})}});
  assert.notEqual(run.status,0,label);
  assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute,`${label}: the serving route is untouched`);
  assert.equal(m.file('.install-release'),`${mainRef}\n`,`${label}: the last-good release record is kept`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pair')),false,`${label}: the abandoned candidate journal is cleared: ${m.file('.gtmworks-pair')} | ${m.file('.gtmworks-updater.log')}`);
  assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false,`${label}: the candidate container is removed`);
  if(label!=='public port') assert.deepEqual(sessionsOf(m),['open','gone'],`${label}: the session the check opened is gone`);
  assert.deepEqual(m.installer().filter(line=>/ (update|install)$/.test(line)),[],`${label}: nothing was installed`);
  assert.ok(existsSync(join(m.dir,'.gtmworks-auto-failed')),`${label}: the failure pause is recorded`);
  assert.doesNotMatch(m.installer().join('\n'),/ restore /,`${label}: no backup was restored over newer data`);
  assert.match(m.file('.gtmworks-updater.log'),/The warm-up failed \(/);
 }
});

test('a delayed Add-on and unavailable resources hold safely, then the warm-up makes progress when the delay clears or resources return (#3504)', t => {
 const {m,files,decision,revalidate}=warmMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 eligibleDecision(decision);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
 // Unavailable memory holds before a candidate starts, keeping the update due without a failure pause.
 const low=m.gtmworks(['updater'],{extra:{...extra,GTMWORKS_WARM_MEM_MB:'10'}});
 ok(low, low.stdout+low.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: available memory 10 MB is below the 512 MB needed/);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false);
 assert.equal(existsSync(join(m.dir,'.gtmworks-auto-failed')),false);
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-due')));
 // A delayed Add-on (probe fails once, then answers) progresses after one wait.
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 const delayFile=join(m.root,'delay-once');
 writeFileSync(delayFile,'1');
 m.clear(); m.clearUpdates();
 const delayed=m.gtmworks(['updater'],{extra:{...extra,WARM_PROBE_FAIL_FILE:delayFile,GTMWORKS_WARM_PROBE_WAIT:'2'}});
 ok(delayed, delayed.stdout+delayed.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
});

test('a failed post-reload verification routes back automatically, keeps a candidate for retained clients, and lets safe progress resume when they leave (#3504)', t => {
 const {m,files,decision,revalidate}=warmMachine(t);
 const newer=hex('9');
 writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
 eligibleDecision(decision);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 const beforeRoute=m.file('scripts/install-nginx.conf');
 const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
 const retainedMarker=join(m.root,'retained-after-fail');
 const failed=m.gtmworks(['updater'],{extra:{...extra,WARM_ROUTED_FAIL:'1',WARM_RETAINED_CLIENTS:'2',WARM_RETAINED_AFTER:retainedMarker,WARM_ROUTED_FAIL_MARKER:retainedMarker}});
 assert.notEqual(failed.status,0);
 // The route was replaced and reloaded, failed verification, was restored and reloaded again; the last-good files
 // and record are back; the candidate is kept only while two retained clients hold it; no backup was restored.
 const reloads=(m.docker().match(/exec -T gateway nginx -s reload/g)??[]).length;
 assert.equal(reloads,2,`reloads: ${m.docker()}\n${m.file('.gtmworks-updater.log')}`);
 assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),true);
 assert.match(m.file('.gtmworks-pair'),/^phase=rolled-back$/m);
 assert.match(m.file('.gtmworks-pair'),/^retained=yes$/m);
 assert.ok(existsSync(join(m.dir,'.gtmworks-auto-failed')));
 assert.doesNotMatch(m.installer().join('\n'),/ restore /);
 // While the retained clients remain, a third version is held without another candidate.
 rmSync(join(m.dir,'.gtmworks-auto-failed'),{force:true});
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 m.clear(); m.clearUpdates();
 const held=m.gtmworks(['updater'],{extra:{...extra,PROBE_HEX:hex('8'),WARM_RETAINED_CLIENTS:'2',WARM_RETAINED_AFTER:retainedMarker}});
 ok(held, held.stdout+held.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-updater.log'),/The automatic update waits: the rolled-back candidate still has retained clients/);
 assert.equal(m.docker().includes('run -d --name gtmworks-install-warm'),false);
 // The clients leave: the next run retires the rolled-back candidate and the pair can make progress again.
 rmSync(m.env.WARM_CANDIDATE_FILE,{force:true});
 writeFileSync(join(m.dir,'.gtmworks-auto-due'),`${m.now()}\n`);
 writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
 m.setRow('button=t auto=t state=idle used=7200');
 m.clear(); m.clearUpdates();
 const resumed=m.gtmworks(['updater'],{extra:{...extra,WARM_RETAINED_CLIENTS:'0'}});
 ok(resumed, resumed.stdout+resumed.stderr+m.file('.gtmworks-updater.log'));
 assert.match(m.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(m.file('.install-release'),`${mainRef.replace(mainHex,newer)}\n`);
});

test('a crash around the commit or an unfinished update is recovered deterministically under the update lock before anything is promoted (#3504)', t => {
 // A crash while committing restores the last-good route and files; retained clients keep the candidate, and the
 // next run retires it once none remain.
 const d=warmMachine(t);
 const m=d.m;
 const beforeRoute=m.file('scripts/install-nginx.conf');
 const newer=hex('9');
 mkdirSync(join(m.dir,'.gtmworks-warm'),{recursive:true});
 writeFileSync(join(m.dir,'.gtmworks-warm/last-good.conf'),beforeRoute);
 writeFileSync(join(m.dir,'.gtmworks-warm/pair.conf'),beforeRoute.replace('location / { set $web web:3000; proxy_pass http://$web; }','location / { return 421; }'));
 writeFileSync(join(m.dir,'scripts/install-nginx.conf'),m.file('.gtmworks-warm/pair.conf'));
 writeFileSync(m.env.WARM_CANDIDATE_FILE,'candidate');
 m.setRow('button=t auto=f state=idle used=');
 m.clear(); m.clearUpdates(); m.clearUpdates();
 const state=[
  'schema=1','phase=committing','attempt=12','generation=4','target_version=main',
  `owner_release=${mainRef}`,`owner_image_id=sha256:${mainHex}`,'owner_build=gowner3504',
  `candidate_release=${mainRef.replace(mainHex,newer)}`,`candidate_image_id=sha256:${newer}`,'candidate_build=gcandidate3504',
  `pair_digest=sha256:${'5'.repeat(64)}`,`last_good_digest=sha256:${'6'.repeat(64)}`,'backup=backups/archive.tgz','retained=no',
 ].join('\n')+'\n';
 writeFileSync(join(m.dir,'.gtmworks-pair'),state);
 const recovered=m.gtmworks(['updater'],{extra:{WARM_RETAINED_CLIENTS:'2'}});
 ok(recovered, recovered.stdout+recovered.stderr);
 assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute);
 assert.match(m.docker(),/exec -T gateway nginx -s reload/);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),true);
 assert.match(m.file('.gtmworks-pair'),/^phase=rolled-back$/m);
 assert.match(m.file('.gtmworks-pair'),/^retained=yes$/m);
 assert.equal(m.file('.install-release'),`${mainRef}\n`);
 // No client holds it now: the next run retires the candidate and clears the journal.
 m.clear();
 const retired=m.gtmworks(['updater'],{extra:{WARM_RETAINED_CLIENTS:'0'}});
 ok(retired, retired.stdout+retired.stderr);
 assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false);
 assert.equal(existsSync(join(m.dir,'.gtmworks-pair')),false);
 // A committed active pair whose route still matches and whose candidate runs stays committed.
 const active=warmMachine(t);
 const am=active.m;
 const target=mainRef.replace(mainHex,newer);
 mkdirSync(join(am.dir,'.gtmworks-warm'),{recursive:true});
 writeFileSync(join(am.dir,'.gtmworks-warm/target-install.sh'),`#!/bin/sh\n# target ${newer}\n`);
 writeFileSync(join(am.dir,'.gtmworks-warm/target-compose.yml'),`services:\n  web:\n    image: ${target}\n`);
 writeFileSync(join(am.dir,'.gtmworks-warm/target-gtmworks.sh'),'#!/bin/sh\n');
 writeFileSync(join(am.dir,'.gtmworks-warm/last-good.conf'),beforeRoute);
 writeFileSync(join(am.dir,'scripts/install-nginx.conf'),beforeRoute.replace('location / { set $web web:3000; proxy_pass http://$web; }','location / { return 421; }'));
 writeFileSync(am.env.WARM_CANDIDATE_FILE,'candidate');
 const digest=`sha256:${createHash('sha256').update(am.file('scripts/install-nginx.conf')).digest('hex')}`;
 writeFileSync(join(am.dir,'.gtmworks-pair'),[
  'schema=1','phase=active','attempt=12','generation=4','target_version=main',
  `owner_release=${mainRef}`,`owner_image_id=sha256:${mainHex}`,'owner_build=gowner3504',
  `candidate_release=${target}`,`candidate_image_id=sha256:${newer}`,'candidate_build=gcandidate3504',
  `pair_digest=${digest}`, `last_good_digest=sha256:${'6'.repeat(64)}`,'backup=backups/archive.tgz','retained=no',
 ].join('\n')+'\n');
 am.setRow('button=t auto=f state=idle used=');
 am.clear(); am.clearUpdates();
 const kept=am.gtmworks(['updater'],{extra:{WARM_RETAINED_CLIENTS:'1'}});
 ok(kept, kept.stdout+kept.stderr);
 assert.match(am.file('.gtmworks-pair'),/^phase=active$/m);
 assert.equal(am.file('.install-release'),`${target}\n`);
 assert.equal(existsSync(am.env.WARM_CANDIDATE_FILE),true);
});

test('a route that fails validation, gateway check or reload leaves no partial route and restores verified last-good before the next promotion (#3504)', t => {
 for(const [label,fault] of [
  ['nginx validation',{WARM_NGINX_TEST_EXIT:'1'}],
  ['gateway check',{WARM_GATEWAY_TEST_EXIT:'1'}],
  ['failed reload',{WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE:null}],
 ]) {
  const {m,files,decision,revalidate}=warmMachine(t);
  const newer=hex('9');
  writeFileSync(join(m.env.FIXTURE,'migrations',newer),'001.sql\n002.sql\n003.sql\n004.sql\n');
  eligibleDecision(decision);
  writeFileSync(revalidate,revalidateJson(true,'ok','the proof still matches the running pair and target artifacts'));
  const beforeRoute=m.file('scripts/install-nginx.conf');
  const extra=dueAuto(m,warmExtra(files,decision,revalidate,newer));
  if(label==='failed reload') { fault.WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE=join(m.root,'reload-fails-once'); writeFileSync(fault.WARM_GATEWAY_RELOAD_FAIL_ONCE_FILE,'1'); }
  const run=m.gtmworks(['updater'],{extra:{...extra,...fault}});
  assert.notEqual(run.status,0,label);
  assert.equal(m.file('scripts/install-nginx.conf'),beforeRoute,`${label}: no latent partial route remains`);
  assert.equal(existsSync(join(m.dir,'.gtmworks-pair')),false,`${label}: the unfinished journal is closed`);
  assert.equal(existsSync(m.env.WARM_CANDIDATE_FILE),false,`${label}: the candidate is removed`);
  assert.equal(m.file('.install-release'),`${mainRef}\n`,`${label}: the last-good release record is kept`);
  assert.ok(existsSync(join(m.dir,'.gtmworks-auto-failed')),`${label}: the failure pause is kept`);
  const reloads=(m.docker().match(/exec -T gateway nginx -s reload/g)??[]).length;
  assert.equal(reloads,label==='nginx validation'?0:label==='gateway check'?1:2,`${label}: reloads ${reloads}`);
 }
});
