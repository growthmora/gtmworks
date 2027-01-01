import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, cpSync, rmSync, existsSync, statSync, openSync, closeSync, fstatSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { releaseCompose, releaseInstaller, writeReleaseAssets } from '../scripts/release-assets.mjs';
import { installJob } from './install-job.mjs';
import { repository } from '../lib/repository.mjs';
import { addonCatalogue } from '../lib/addons.mjs';
import { archiveReadArm } from './archive-read.mjs';

// Every release publishes one tested image and a GitHub Release whose compose file and install script are all an
// install needs (#49). The source install keeps building from a checkout until a later ticket switches it.
const app=`ghcr.io/${repository}:1.2.3@sha256:`+'a'.repeat(64);
// The work sandbox image every Company's sandbox runs (#392): a second image of the same release, pinned the same way.
const sandbox=`ghcr.io/${repository}-sandbox:1.2.3@sha256:`+'b'.repeat(64);
// The Plan board Add-on's image (#1546): published by its own release tag, under its own version, pinned the same way.
const planBoard=`ghcr.io/${repository}-plan-board:0.1.0@sha256:`+'c'.repeat(64);
const sourceCompose=readFileSync('docker-compose.install.yml','utf8');
const sourceInstaller=readFileSync('scripts/install.sh','utf8');
const pinnedImages=load(sourceCompose).services;

test('the source compose file pins every upstream image to a reviewed multi-platform index digest', () => {
 // A tag such as supabase/gotrue:v2.197.0 can be pushed again upstream; a digest names the reviewed bytes, for both the
 // source install and every release. The index digest (not one platform's) keeps amd64 and arm64 installs on it.
 for(const [name,service] of Object.entries(pinnedImages)) {
  if(service.image.startsWith('gtmworks-local:')||service.image.startsWith('gtmworks-plan-board-local:')) continue;
  assert.match(service.image,/^[a-z0-9][\w./-]*:[\w.-]+@sha256:[a-f0-9]{64}$/,`${name}: ${service.image}`);
 }
});

test('the Dockerfile pins every external base image to a reviewed multi-platform index digest', () => {
 // A base tag such as node:22-bookworm-slim can be pushed again upstream, and the release build runs with the job's
 // package-write token; a digest names the reviewed bytes. A FROM naming an earlier stage builds on that stage. The Plan
 // board Add-on's image (#1366) is held to the same.
 for(const file of ['Dockerfile','addons/plan-board/Dockerfile']) {
 const stages=new Set();
 const bases=[...readFileSync(file,'utf8').matchAll(/^FROM\s+(\S+)(?:\s+AS\s+(\S+))?\s*$/gim)];
 assert.ok(bases.length>0,'the scan finds the FROM lines');
 let external=0;
 for(const [line,base,stage] of bases) {
  if(!stages.has(base)) {
   external++;
   assert.match(base,/^[a-z0-9][\w./-]*:[\w.-]+@sha256:[a-f0-9]{64}$/,line);
  }
  if(stage) stages.add(stage);
 }
 assert.ok(external>0,'the scan finds an external base image');
 }
});

test('a release refuses an upstream image the source compose file does not pin, and never resolves a tag', () => {
 const compose='services:\n  web:\n    image: gtmworks-local:237\n  auth:\n    image: supabase/gotrue:v2.197.0\n';
 assert.throws(()=>releaseCompose(compose,app,planBoard),/supabase\/gotrue:v2\.197\.0 is not pinned/);
 assert.throws(()=>releaseCompose(compose.replace('v2.197.0','v2.197.0@sha256:short'),app,planBoard),/supabase\/gotrue:v2\.197\.0@sha256:short is not pinned/);
 // Neither the release workflow nor CI may turn a tag into a digest when it writes the release files.
 assert.doesNotMatch(readFileSync('scripts/release-assets.mjs','utf8'),/imagetools|RepoDigests|child_process/);
 assert.doesNotMatch(readFileSync('.github/workflows/ci.yml','utf8'),/--local-digests/);
});

test('the release compose file pins every image by digest and runs the released app image and the Plan board Add-on', () => {
 const text=releaseCompose(sourceCompose,app,planBoard);
 const images=text.split('\n').filter(line=>/^\s*image:/.test(line));
 assert.equal(images.length,Object.keys(pinnedImages).length);
 for(const line of images) assert.match(line,/@sha256:[a-f0-9]{64}$/,line);
 assert.doesNotMatch(text,/^\s*build:/m,'a release builds nothing');
 const yaml=load(text);
 assert.equal(yaml.services.web.image,app);
 assert.equal(yaml.services.worker.image,app);
 assert.equal(yaml.services.web.build,undefined);
 // The Plan board Add-on (#1546): its service runs the published image, pinned by digest, and the app's gate keeps its
 // address of it, so the Plan board opens on a release install as on a source install.
 assert.equal(yaml.services['plan-board'].image,planBoard);
 assert.equal(yaml.services['plan-board'].build,undefined);
 assert.equal(yaml.services.web.environment.PLAN_BOARD_ADDRESS,'http://plan-board:8080');
 // Every upstream image is the reviewed one from the source compose file, byte for byte.
 for(const [name,service] of Object.entries(pinnedImages)) if(!/^gtmworks-(plan-board-)?local:/.test(service.image)) assert.equal(yaml.services[name].image,service.image,name);
 // Everything else is the source install exactly: the same volumes, mounts, ports and settings.
 const withoutImage=service=>Object.fromEntries(Object.entries(service).filter(([key])=>key!=='image'&&key!=='build'));
 for(const [name,service] of Object.entries(load(sourceCompose).services)) assert.deepEqual(withoutImage(yaml.services[name]),withoutImage(service),name);
 assert.deepEqual(yaml.volumes,load(sourceCompose).volumes);
});

test('the release compose file refuses a Plan board Add-on image without a digest, or a compose file without the Add-on', () => {
 for(const reference of [undefined,'',`ghcr.io/${repository}-plan-board:0.1.0`,'gtmworks-plan-board-local:1'])
  assert.throws(()=>releaseCompose(sourceCompose,app,reference),/Plan board Add-on image must be a reference with a sha256 digest/);
 const withoutAddon=sourceCompose.replace(/^    image: gtmworks-plan-board-local:\S+$/m,'');
 assert.throws(()=>releaseCompose(withoutAddon,app,planBoard),/Plan board Add-on's image once \(found 0\)/);
 assert.throws(()=>releaseCompose(sourceCompose.replace('build: addons/plan-board','build: addons/other'),app,planBoard),/build/);
});

// #3410: a main build pins the Plan board Add-on it built from its own commit, under the moving tag main; a tagged build
// pins its catalogue's versioned image. Either is named by digest, and nothing else of the files differs.
test('a main build\'s install files name the Plan board Add-on built from its own commit, by digest; a tagged build\'s the versioned one (#3410)', () => {
 const mainApp=`ghcr.io/${repository}:main@sha256:`+'a'.repeat(64),mainAddon=`ghcr.io/${repository}-plan-board:main@sha256:`+'e'.repeat(64);
 const main=load(releaseCompose(sourceCompose,mainApp,mainAddon));
 assert.equal(main.services['plan-board'].image,mainAddon);
 assert.equal(main.services.web.image,mainApp);
 const tagged=load(releaseCompose(sourceCompose,app,planBoard));
 assert.equal(tagged.services['plan-board'].image,planBoard);
 assert.deepEqual(Object.keys(main.services),Object.keys(tagged.services));
 for(const name of Object.keys(main.services)) if(!['plan-board'].includes(name)&&main.services[name].image!==mainApp) assert.equal(main.services[name].image,tagged.services[name].image,name);
});

test('the release compose file refuses an app reference without a digest', () => {
 for(const reference of [`ghcr.io/${repository}:1.2.3`,`ghcr.io/${repository}@sha256:abc`,'x y@sha256:'+'a'.repeat(64)])
  assert.throws(()=>releaseCompose(sourceCompose,reference,planBoard),/digest/);
 assert.throws(()=>releaseCompose(sourceCompose.replace('build: .','build: ./other'),app,planBoard),/build/);
});

test('the release files are written together from the source files alone', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-assets-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 writeReleaseAssets(app,directory,sandbox,planBoard);
 assert.deepEqual(readdirSync(directory).sort(),['docker-compose.install.yml','install.sh']);
 assert.equal(readFileSync(join(directory,'docker-compose.install.yml'),'utf8'),releaseCompose(sourceCompose,app,planBoard));
 assert.equal(readFileSync(join(directory,'install.sh'),'utf8'),releaseInstaller(sourceInstaller,app,sandbox));
});

// The work sandbox image is fetched with the release, the way the app image is (#392, ADR 0059): a release names it by
// tag and a digest, so a tag pushed again cannot change what every Company's sandbox runs. A source checkout builds it.
test('a release pins the work sandbox image every Company runs, by tag and digest', t => {
 const script=releaseInstaller(sourceInstaller,app,sandbox);
 assert.match(script,new RegExp(`^sandbox_image=ghcr\\.io/${repository}-sandbox:1\\.2\\.3@sha256:b{64}$`,'m'));
 assert.throws(()=>releaseInstaller(sourceInstaller,app,`ghcr.io/${repository}-sandbox:1.2.3`),/digest/);
 assert.throws(()=>releaseInstaller(sourceInstaller,app),/digest/);
 const local='localhost:5000/gtmworks-sandbox@sha256:'+'d'.repeat(64);
 assert.match(releaseInstaller(sourceInstaller,app,local),new RegExp(`^sandbox_image=${local.replace(/[.]/g,'\\.')}$`,'m'));
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-assets-sandbox-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 assert.throws(()=>writeReleaseAssets(app,directory,'gtmworks-sandbox:latest',planBoard),/digest/);
 assert.equal(readdirSync(directory).length,0,'nothing is written when the sandbox image is not pinned');
});

test('a release can name a registry with a port', () => {
 const local='localhost:5000/gtmworks@sha256:'+'d'.repeat(64);
 const localSandbox='localhost:5000/gtmworks-sandbox@sha256:'+'d'.repeat(64);
 assert.match(releaseCompose(sourceCompose,local,planBoard),new RegExp(`image: ${local.replace(/[.]/g,'\\.')}\\n`));
 assert.match(releaseInstaller(sourceInstaller,local,localSandbox),new RegExp(`^release_image=${local.replace(/[.]/g,'\\.')}$`,'m'));
 assert.match(releaseInstaller(sourceInstaller,local,localSandbox),new RegExp(`^sandbox_image=${localSandbox.replace(/[.]/g,'\\.')}$`,'m'));
 assert.throws(()=>releaseCompose(sourceCompose,'gtmworks@sha256:'+'d'.repeat(64),planBoard),/digest/);
});

test('the release install script is the source installer with the released image and its work sandbox image set, and nothing else', () => {
 const script=releaseInstaller(sourceInstaller,app,sandbox);
 const changed=script.split('\n').filter((line,index)=>line!==sourceInstaller.split('\n')[index]);
 assert.deepEqual(changed,[`release_image=${app}`,`sandbox_image=${sandbox}`]);
 assert.match(sourceInstaller,/^release_image=$/m);
 assert.match(sourceInstaller,/^sandbox_image=$/m);
 assert.throws(()=>releaseInstaller(sourceInstaller.replace(/^release_image=$/m,''),app,sandbox),/release_image/);
 assert.throws(()=>releaseInstaller(sourceInstaller.replace(/^sandbox_image=$/m,''),app,sandbox),/sandbox_image/);
 assert.throws(()=>releaseInstaller(sourceInstaller,`ghcr.io/${repository}:latest`,sandbox),/digest/);
});

// Every path the source installer and its compose file read from the checkout (relative mounts, the lib folder the
// install-env helper runs from, and the migrations it streams) must be inside the image, under /app/install.
function checkoutPaths() {
 const fixed=['scripts/engine-template.yml'];
 const paths=new Set();
 for(const service of Object.values(load(sourceCompose).services)) for(const volume of service.volumes||[]) {
  const source=volume.split(':')[0];
  if(source.startsWith('./')) paths.add(source.slice(2));
 }
 for(const match of sourceInstaller.matchAll(/\$PWD\/([\w./-]+):/g)) if(!match[1].startsWith('.')) paths.add(match[1]);
 for(const match of sourceInstaller.matchAll(/for file in ([\w/]+)\/\*\.sql/g)) paths.add(match[1]);
 return [...new Set([...fixed,...paths])].sort();
}

test('the image carries every file an install reads from a source checkout', () => {
 const paths=checkoutPaths();
 for(const expected of ['lib','scripts/install-db.sql','scripts/local-default-privileges.sql','scripts/install-key.sh','scripts/install-nginx.conf','supabase/migrations'])
  assert.ok(paths.includes(expected),`the scan finds ${expected}`);
 const dockerfile=readFileSync('Dockerfile','utf8');
 const copied=[...dockerfile.matchAll(/^COPY --from=build --chown=node:node (.+) (\.\/install\/[\w./-]*)$/gm)]
  .flatMap(([,sources,target])=>sources.split(' ').map(source=>{
   const relative=source.replace(/^\/app\//,'');
   return target.endsWith('/')&&!target.endsWith(`${relative}/`)?`${target.slice('./install/'.length)}${relative.split('/').at(-1)}`:target.slice('./install/'.length).replace(/\/$/,'');
  }));
 for(const path of paths) assert.ok(copied.includes(path),`${path} is copied to /app/install/${path}: ${copied.join(', ')}`);
});

// A Docker stand-in for a directory that holds only the two release files. The image is a folder built from the
// Dockerfile's /app/install copies; extraction copies it into the install directory, as the container would.
function imageFolder(t) {
 const root=mkdtempSync(join(tmpdir(),'gtmworks-image-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 for(const path of checkoutPaths()) cpSync(path,join(root,path),{recursive:true});
 return root;
}
const dockerShim=`#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\n';;
 # A fresh machine holds no image, so the installer pulls each it is pinned to (#3195).
 'image inspect --format {{.Os}}/{{.Architecture}} '*) exit 1;;
 pull*) echo "Digest: \${2#*@}";;
 *' sh -ec '*/app/install/*)
  # Runs the installer's own extraction script, with the image's /app/install and the mounted /install mapped here.
  eval "script=\\\${$#}"
  umask 022; sh -ec "$(printf '%s' "$script" | sed -e "s#/app/install/#$IMAGE_ROOT/#g" -e 's#/install/#./#g')";;
 *' cat /app/release-source/scripts/get.sh') cat "$IMAGE_GET";;
 *install-env.mjs\\ engine-key*) printf 'a1%.0s' $(seq 1 32);;
 *install-env.mjs\\ generate*) printf 'GENERATED=1\\n';;
 *'count(*) from public.companies'*) echo 1;;
 # A backup is checked as a restore checks it (#3079): the archive these runs write holds what an install from before
 # its Engines had, which the check accepts; tests/install-backup.test.mjs proves the copy and its check.
${archiveReadArm({entries:"printf '%s\\n' .env.install var/lib/postgresql/data/ etc/postgresql-custom/ var/lib/storage/"})}
 *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
 # The migrations a database applied, read before an update that drops tables backs up (#1295): none recorded, so these
 # cases take no backup; tests/install-backup.test.mjs proves the backup itself.
 *"to_regclass('gtmworks_install.schema_migrations')"*) echo f;;
 # The Add-ons the install has (#1367): none, so none starts again.
 *' -v addon='*) cat > /dev/null;;
 *'exec -T db psql'*)
  # The cutover's own transaction is kept apart from the migrations before it (ADR 0023).
  cat > "$MIGRATION_SQL.in"
  if grep -q 'Applying migration: [^ ]*_cutover\.sql' "$MIGRATION_SQL.in"; then mv "$MIGRATION_SQL.in" "$MIGRATION_SQL.cutover"; else mv "$MIGRATION_SQL.in" "$MIGRATION_SQL"; fi
  exit "\${MIGRATION_EXIT:-0}";;
esac
`;
function releaseDirectory(t,{compose=releaseCompose(sourceCompose,app,planBoard),sandboxImage=sandbox}={}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-release-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 writeFileSync(join(directory,'docker-compose.install.yml'),compose);
 writeFileSync(join(directory,'install.sh'),releaseInstaller(sourceInstaller,app,sandboxImage));
 const bin=mkdtempSync(join(tmpdir(),'gtmworks-release-bin-'));
 t.after(()=>rmSync(bin,{recursive:true,force:true}));
 writeFileSync(join(bin,'docker'),dockerShim,{mode:0o755});
 const env={...process.env,PATH:`${bin}:${process.env.PATH}`,COMMANDS:join(bin,'commands'),MIGRATION_SQL:join(bin,'migration.sql'),IMAGE_ROOT:imageFolder(t),IMAGE_GET:join(process.cwd(),'scripts/get.sh')};
 const runWith=(extra,...args)=>spawnSync('sh',['install.sh',...args],{cwd:directory,env:{...env,...extra},encoding:'utf8'});
 return {directory,imageRoot:env.IMAGE_ROOT,run:(...args)=>runWith({},...args),runWith,clear:()=>rmSync(env.COMMANDS,{force:true}),
  commands:()=>existsSync(env.COMMANDS)?readFileSync(env.COMMANDS,'utf8'):'',sql:()=>readFileSync(env.MIGRATION_SQL,'utf8'),
  cutover:()=>existsSync(`${env.MIGRATION_SQL}.cutover`)?readFileSync(`${env.MIGRATION_SQL}.cutover`,'utf8'):'',
  installed:()=>existsSync(join(directory,'.install-release'))?readFileSync(join(directory,'.install-release'),'utf8'):null,
  sandboxImage:()=>existsSync(join(directory,'.work-sandbox-image'))?readFileSync(join(directory,'.work-sandbox-image'),'utf8'):null,
  use:image=>{
   writeFileSync(join(directory,'docker-compose.install.yml'),releaseCompose(sourceCompose,image,planBoard));
   writeFileSync(join(directory,'install.sh'),releaseInstaller(sourceInstaller,image,sandboxImage));
  }};
}

test('a release install pulls the image by digest, takes its install files from it and builds nothing', t => {
 const release=releaseDirectory(t);
 assert.deepEqual(readdirSync(release.directory).sort(),['docker-compose.install.yml','install.sh']);
 const result=release.run();
 assert.equal(result.status,0,result.stderr);
 const commands=release.commands().split('\n');
 const index=pattern=>commands.findIndex(line=>pattern.test(line));
 // The two looks before it are read-only: the Docker here is one the install's containers start on (#4071), and whether a
 // previous release's Engine container runs here (#378).
 assert.equal(commands[0],'version --format {{.Server.APIVersion}}');
 assert.equal(commands[1],'ps -aq --filter label=com.docker.compose.project=gtmworks-install --filter label=com.docker.compose.service=hermes');
 // Docker is asked whether it already holds the image the release pins, and lacking it pulls it (#3195).
 assert.equal(commands[2],`image inspect --format {{.Os}}/{{.Architecture}} ${app}`);
 assert.equal(commands[3],`pull ${app}`);
 assert.match(result.stdout,/Digest: sha256:a{64}/);
 // The work sandbox image of the release is pulled the same way and recorded as the one every Company's sandbox runs.
 const sandboxPull=index(new RegExp(`^pull ${sandbox.replace(/[.]/g,'\\.')}$`));
 assert.ok(sandboxPull>0,commands.join('\n'));
 assert.equal(release.sandboxImage(),`${sandbox}\n`);
 const extract=index(/cp -R \/app\/install\/\. \/install\//);
 assert.ok(extract>0);
 assert.ok(commands[extract].startsWith(`run --rm --user ${process.getuid()}:${process.getgid()} -v ${release.directory}:/install ${app} sh -ec `),commands[extract]);
 assert.ok(extract<index(/install-env\.mjs generate/));
 assert.ok(index(/install-env\.mjs generate/)<index(/exec -T db psql/));
 assert.equal(index(/\bbuild\b/),-1);
 assert.equal(index(/\blogin\b/),-1);
 assert.ok(index(/exec -T db psql/)<index(/up -d --wait --wait-timeout 300$/));
 // The cutover is its own transaction, after the app and the worker started (ADR 0023): the release this one replaced
 // stops serving before anything it reads is removed.
 const transactions=commands.map((line,at)=>/exec -T db psql .*--single-transaction/.test(line)?at:-1).filter(at=>at>=0);
 assert.equal(transactions.length,2,commands.join('\n'));
 assert.ok(transactions[1]>index(/up -d --wait --wait-timeout 300$/),'the cutover comes after the app starts');
 assert.match(release.cutover(),/\\ir \/migrations\/20270416000000_one_set_of_tools_cutover\.sql/);
 assert.doesNotMatch(release.sql(),/_cutover\.sql/,'the migrations before the app leave the cutover out');
 // The files the compose file mounts are in place before anything starts, and the migrations come from the image.
 for(const path of checkoutPaths()) assert.ok(existsSync(join(release.directory,path)),path);
 assert.equal(statSync(join(release.directory,'scripts/install-key.sh')).mode & 0o111,0o111);
 const first=readdirSync('supabase/migrations').filter(name=>name.endsWith('.sql')&&!name.endsWith('.verify.sql')).sort()[0];
 assert.match(release.sql(),new RegExp(`\\\\ir /migrations/${first.replace(/[.]/g,'\\.')}`));
 assert.equal(existsSync(join(release.directory,'.install-lock')),false);
});

test('a release install refuses a compose file from another release and an update that names a source version', t => {
 const other=releaseCompose(sourceCompose,app.replace(/a{64}$/,'b'.repeat(64)),planBoard);
 const mismatched=releaseDirectory(t,{compose:other});
 const refused=mismatched.run();
 assert.notEqual(refused.status,0);
 assert.match(refused.stderr,/docker-compose\.install\.yml/);
 assert.equal(mismatched.commands(),'');
 const release=releaseDirectory(t);
 writeFileSync(join(release.directory,'.env.install'),`GENERATED=1\nHERMES_API_KEY=${'k'.repeat(64)}\n`);
 const update=release.run('update','main');
 assert.notEqual(update.status,0);
 assert.match(update.stderr,/next release/);
 const updated=release.run('update');
 assert.equal(updated.status,0,updated.stderr);
 // The install's Companies are read from the running database before the update changes anything (#385); before them
 // only the work sandboxes' volumes and networks are listed, which changes nothing (#479).
 assert.match(release.commands().replace(/^(volume ls -q|network ls --format \{\{\.Name\}\})\n/gm,''),/^compose .*exec -T db psql .*count\(\*\) from public\.companies;\n/);
 assert.match(release.commands(),/^pull /m);
 // A release pins every service by digest: update lets compose recreate whatever the new release changed (a database,
 // gateway or Storage digest, not only the app), and the gateway reloads the configuration the extraction replaced.
 const commands=release.commands().split('\n');
 const up=commands.findIndex(line=>/ up -d /.test(line));
 assert.match(commands[up],/ up -d --wait --wait-timeout 300$/);
 // No `up` limits itself to some services (the gateway's config check, `run --rm --no-deps gateway nginx -t`, starts none).
 assert.doesNotMatch(release.commands(),/ up [^\n]*--no-deps/);
 assert.ok(commands.findIndex(line=>/exec -T gateway nginx -s reload$/.test(line))>up);
});

test('a source checkout is never treated as a release install directory', t => {
 const release=releaseDirectory(t);
 mkdirSync(join(release.directory,'scripts'));
 writeFileSync(join(release.directory,'scripts/install.sh'),sourceInstaller);
 const refused=release.run();
 assert.equal(refused.status,1);
 assert.match(refused.stderr,/source checkout/);
 assert.equal(release.commands(),'');
});

test('a failed release update records no release, and rolling back takes only the previous release files', t => {
 const release=releaseDirectory(t);
 assert.equal(release.run().status,0);
 const next=app.replace(/a{64}$/,'c'.repeat(64));
 // The next image adds a migration that fails.
 const nextRoot=mkdtempSync(join(tmpdir(),'gtmworks-next-image-'));
 t.after(()=>rmSync(nextRoot,{recursive:true,force:true}));
 cpSync(release.imageRoot,nextRoot,{recursive:true});
 writeFileSync(join(nextRoot,'supabase/migrations/99999999999999_next.sql'),'select 1/0;');
 release.use(next);
 const failed=release.runWith({MIGRATION_EXIT:'3',IMAGE_ROOT:nextRoot},'update');
 assert.equal(failed.status,3,failed.stderr);
 assert.match(release.sql(),/99999999999999_next\.sql/);
 // The files on disk are the next release's while the old app serves: no release is recorded, so neither the next
 // release's files nor the previous ones may back up or restore (both restart the stack on mismatched files).
 assert.equal(release.installed(),null);
 for(const image of [next,app]) {
  release.use(image);
  release.clear();
  assert.equal(release.run('backup').status,1,image);
  assert.equal(release.commands(),'',image);
 }
 // Rolling back is an update with the previous release's files: its migrations replace the next ones, none stale.
 release.use(app);
 const rolledBack=release.run('update');
 assert.equal(rolledBack.status,0,rolledBack.stderr);
 assert.equal(existsSync(join(release.directory,'supabase/migrations/99999999999999_next.sql')),false);
 assert.doesNotMatch(release.sql(),/99999999999999_next/);
 assert.equal(release.installed(),`${app}\n`);
 assert.equal(release.run('backup').status,0);
});

test('a release install backs up and restores only with the files of the release it runs', t => {
 const release=releaseDirectory(t);
 assert.equal(release.run('backup').status,1);
 const installed=release.run();
 assert.equal(installed.status,0,installed.stderr);
 assert.equal(release.installed(),`${app}\n`);
 const backup=release.run('backup');
 assert.equal(backup.status,0,backup.stderr);
 const archive=join('backups',readdirSync(join(release.directory,'backups'))[0]);
 // The next release's files are in place but its update has not run: backup and restore restart the stack, which would
 // start the new app on the old schema, so both stop before touching Docker.
 const next=app.replace(/a{64}$/,'c'.repeat(64));
 release.use(next);
 for(const args of [['backup'],['restore',archive]]) {
  release.clear();
  const refused=release.run(...args);
  assert.equal(refused.status,1,args[0]);
  assert.match(refused.stderr,/sh install\.sh update/,args[0]);
  assert.equal(release.commands(),'',args[0]);
 }
 assert.equal(readdirSync(join(release.directory,'backups')).length,1);
 // Only the compose file replaced: the install script still matches what runs, the compose file does not.
 writeFileSync(join(release.directory,'install.sh'),releaseInstaller(sourceInstaller,app,sandbox));
 release.clear();
 assert.equal(release.run('backup').status,1);
 assert.equal(release.commands(),'');
 // A finished update records the new release.
 release.use(next);
 const updated=release.run('update');
 assert.equal(updated.status,0,updated.stderr);
 assert.equal(release.installed(),`${next}\n`);
 assert.equal(release.run('backup').status,0);
});

test('a release update replaces the mounted install files in place, so the running database and gateway see them', t => {
 const release=releaseDirectory(t);
 assert.equal(release.run().status,0);
 // The running db and gateway containers hold bind mounts of these: the folder and each file, by inode. A folder or file
 // made anew would be invisible to them, and psql would read the old, deleted migrations folder before compose up.
 const mounted=Object.values(load(sourceCompose).services).flatMap(service=>service.volumes||[])
  .map(volume=>volume.split(':')[0]).filter(source=>source.startsWith('./')).map(source=>source.slice(2));
 assert.ok(mounted.includes('supabase/migrations')&&mounted.includes('scripts/install-nginx.conf'));
 // Held open like a bind mount holds them, so a deleted inode cannot be reused, and read back through that handle: what
 // the running container sees.
 const held=Object.fromEntries(mounted.map(path=>[path,openSync(join(release.directory,path),'r')]));
 t.after(()=>Object.values(held).forEach(fd=>closeSync(fd)));
 const seen=path=>`/proc/self/fd/${held[path]}`;
 const inodes=()=>Object.fromEntries(mounted.map(path=>[path,statSync(join(release.directory,path)).ino]));
 const before=Object.fromEntries(mounted.map(path=>[path,fstatSync(held[path]).ino]));
 assert.deepEqual(inodes(),before);
 const nextRoot=mkdtempSync(join(tmpdir(),'gtmworks-next-image-'));
 t.after(()=>rmSync(nextRoot,{recursive:true,force:true}));
 cpSync(release.imageRoot,nextRoot,{recursive:true});
 writeFileSync(join(nextRoot,'supabase/migrations/99999999999999_next.sql'),'select 1;');
 writeFileSync(join(nextRoot,'scripts/install-nginx.conf'),'# next gateway\n');
 const next=app.replace(/a{64}$/,'c'.repeat(64));
 release.use(next);
 const updated=release.runWith({IMAGE_ROOT:nextRoot},'update');
 assert.equal(updated.status,0,updated.stderr);
 assert.deepEqual(inodes(),before);
 assert.ok(readdirSync(seen('supabase/migrations')).includes('99999999999999_next.sql'));
 assert.equal(readFileSync(seen('scripts/install-nginx.conf'),'utf8'),'# next gateway\n');
 // Rolling back empties the same folder of the next release's migrations.
 release.use(app);
 assert.equal(release.run('update').status,0);
 assert.deepEqual(inodes(),before);
 assert.equal(readdirSync(seen('supabase/migrations')).includes('99999999999999_next.sql'),false);
 assert.ok(readdirSync(seen('supabase/migrations')).length>0);
});

// #437: a gtmworks command from before #437 never replaces itself, but its update runs the new release's install.sh, which
// leaves the get.sh its image carries. The running command is the old file: the new one is moved over it, never written in.
test('a release install or update leaves the gtmworks command its image carries, and refuses one that is not the installer', t => {
 const release=releaseDirectory(t);
 assert.equal(release.run().status,0);
 assert.equal(existsSync(join(release.directory,'gtmworks.sh')),false,'a folder without the command (install.sh run by hand) gets none');
 const command=join(release.directory,'gtmworks.sh');
 writeFileSync(command,'#!/bin/sh\n# an older gtmworks command\n');
 const held=openSync(command,'r');
 t.after(()=>closeSync(held));
 const updated=release.run('update');
 assert.equal(updated.status,0,updated.stderr);
 assert.equal(readFileSync(command,'utf8'),readFileSync('scripts/get.sh','utf8'));
 assert.equal(statSync(command).mode & 0o111,0o111);
 assert.equal(readFileSync(`/proc/self/fd/${held}`,'utf8'),'#!/bin/sh\n# an older gtmworks command\n','the running copy is not written into');
 const bad=join(release.directory,'not-get.sh');
 writeFileSync(bad,'<html>Not Found</html>\n');
 writeFileSync(command,'#!/bin/sh\n# an older gtmworks command\n');
 const refused=release.runWith({IMAGE_GET:bad},'update');
 assert.equal(refused.status,0,refused.stderr);
 assert.match(refused.stderr,/^The gtmworks command in .* is not the gtmworks installer: gtmworks\.sh is kept\.$/m);
 assert.equal(readFileSync(command,'utf8'),'#!/bin/sh\n# an older gtmworks command\n');
 assert.equal(existsSync(join(release.directory,'gtmworks.sh.tmp')),false);
});

test('CI updates a release install on a real database, applying a new migration through the running bind mount', () => {
 const install=installJob();
 const step=install.steps.find(step=>step.env?.INSTALL_REF);
 assert.ok(step,'the job runs the install proof');
 // The proof keeps the source install's checks before the release install's, which it leaves unchanged (#402).
 assert.ok(step.run.indexOf("fail 'first install'")<step.run.indexOf("fail 'the previous release install'"));
 assert.equal(step.env.DOCKER_HOST,'tcp://127.0.0.1:2375');
 const run=step.run;
 for(const pattern of [
  /compose down -v \|\| fail/,
  /registry:2\.8\.3/,
  /docker tag "\$\(web_image_tag\)" localhost:5000\/gtmworks:0\.0\.0-ci/,
  // The work sandbox image the source install built is pushed beside the app image and pinned in every release file (#392).
  /docker tag gtmworks-work-sandbox:local localhost:5000\/gtmworks-sandbox:0\.0\.0-ci/,
  /sandbox=\$\(publish_sandbox 0\.0\.0-ci\)/,
  // The previous release is the last one before the Engines, a fixed commit rather than this pull request's base or
  // origin/main (#378, C1), built and installed from its own two release files; the next release carries one migration
  // more, which the update must read through the running db's /migrations.
  /previous_release_commit=8f47abe1761548a45de72937fac443a4bdea3eb6/,
  /previous_release=\$previous_release_commit/,
  /git worktree add "\$RUNNER_TEMP\/previous-release" "\$previous_release"/,
  /release_image "\$previous_release" localhost:5000\/gtmworks:0\.0\.0-main "\$RUNNER_TEMP\/previous-release"/,
  /node scripts\/release-assets\.mjs "\$previous" "\$root\/release-previous"/,
  /FROM localhost:5000\/gtmworks:0\.0\.0-ci\nRUN echo .*> \/app\/install\/supabase\/migrations\/99999999999998_release_update_probe\.sql/,
  /node scripts\/release-assets\.mjs "\$first" release-first "\$sandbox" "\$plan_board" \|\|/,
  /node scripts\/release-assets\.mjs "\$next" release-next "\$sandbox" "\$plan_board" \|\|/,
  /\[\[ \$\(ls -A "\$dir" \| wc -l\) == 2 \]\]/,
  /sh "\$dir\/install\.sh" \|\| fail 'the previous release install'/,
  // The update from the one-Engine release is refused since this release drops tables (#1296); the next release's
  // migration through the running bind mount is the one-line and updater areas' own.
  /fail 'an update of the one-Engine release to a release that drops tables must be refused'/,
  // The release that refusal names updates to this one in the release-update area, from its own published files,
  // backing up before the drop (#1296, #1295).
  /stable=\$\(node scripts\/latest-release\.mjs "\$dir" "\$1"\)/,
  /\[\[ \$stable != v0\.3\.0 \|\| \$dropping == \*20270609000001_old_board_dropped_cutover\.sql\* \]\]/,
  /to_regclass\('gtmworks_install\.release_update_probe'\)/,
  /exec -T db ls \/migrations/,
  /\.install-release/,
  /\/api\/health \/sign-in/,
 ]) assert.match(run,pattern);
 assert.ok(run.indexOf("fail 'an update of the one-Engine release to a release that drops tables must be refused'")>run.indexOf("|| fail 'the previous release install'"));
});

test('the install proof runs on one Docker machine per area and a GitHub-hosted runner does not wait for its removal', () => {
 // Each install job has its own fresh machine (#406); an EXIT trap in a step fires when that step ends, so a step that
 // removes the machine must be the job's last. A GitHub-hosted runner throws its machine away with the job, so the step
 // is left for a runner that is reused.
 const steps=installJob().steps;
 const at=test=>steps.findIndex(test);
 // The machine starts through scripts/ci-install-machine.sh, which every job that starts one uses (#608).
 const machine=readFileSync('scripts/ci-install-machine.sh','utf8');
 const start=at(step=>/^bash scripts\/ci-install-machine\.sh start$/.test((step.run||'').trim()));
 assert.match(machine,/run -d --privileged --name install-docker/);
 const proof=at(step=>step.env?.INSTALL_REF);
 const removes=steps.flatMap((step,index)=>/rm -fv install-docker|ci-install-machine\.sh stop/.test(step.run||'')?[index]:[]);
 assert.ok(start>=0&&start<proof,'the daemon starts in its own step before the proof');
 assert.equal(steps[start].env?.DOCKER_HOST,undefined,'the start step talks to the runner Docker');
 assert.match(machine,/machine=tcp:\/\/127\.0\.0\.1:2375\n/);
 assert.match(machine,/docker --host "\$machine" info > \/dev\/null 2>&1 && break/,'the start step waits for the daemon');
 assert.equal(steps[proof].env?.DOCKER_HOST,'tcp://127.0.0.1:2375','the proof runs on that daemon');
 assert.deepEqual(removes,[steps.length-1],'only the last step removes the daemon');
 assert.equal(steps.at(-1).if,"${{ always() && runner.environment != 'github-hosted' }}");
 for(const step of steps.slice(0,-1)) assert.doesNotMatch(step.run||'',/trap .*install-docker/,step.name);
});

test('the source installer still builds from its checkout, the work sandbox image included', () => {
 assert.match(sourceInstaller,/^release_image=$/m);
 assert.match(sourceInstaller,/^sandbox_image=$/m);
 assert.match(sourceInstaller,/compose build web/);
 assert.match(sourceInstaller,/docker build --tag "\$work_sandbox_tag" sandbox/);
 assert.equal(load(sourceCompose).services.web.build,'.');
});

// The release workflow: build both platforms, test an install from the two release files, then move stable.
const workflow=load(readFileSync('.github/workflows/release.yml','utf8'));
const workflowText=readFileSync('.github/workflows/release.yml','utf8');
const runs=job=>workflow.jobs[job].steps.map(step=>step.run||'').join('\n');

// A tag push runs the workflow file of the tagged commit, which an unreviewed commit could rewrite. So a tag only starts
// a workflow with no permissions, and publishing runs on workflow_run, which always runs main's reviewed release.yml.
const tagWorkflow=load(readFileSync('.github/workflows/release-tag.yml','utf8'));

test('a vX.Y.Z tag only requests a release; the publishing workflow runs from main on workflow_run', () => {
 assert.equal(tagWorkflow.name,'Release tag');
 assert.deepEqual(tagWorkflow.on,{push:{tags:['v[0-9]+.[0-9]+.[0-9]+','plan-board-v[0-9]+.[0-9]+.[0-9]+']}});
 assert.deepEqual(tagWorkflow.permissions,{});
 for(const job of Object.values(tagWorkflow.jobs)) {
  assert.equal(job.permissions,undefined);
  assert.equal(job.steps.some(step=>step.uses),false);
 }
 assert.deepEqual(Object.keys(workflow.on),['workflow_run']);
 assert.deepEqual(workflow.on.workflow_run,{workflows:['CI','Release tag'],types:['completed']});
 // github.ref and github.sha name main on workflow_run; the commit and tag come only from the checked provenance.
 assert.doesNotMatch(workflowText,/github\.(sha|ref|ref_name)\b/);
 const provenance=workflow.jobs.provenance;
 assert.deepEqual(provenance.permissions,{contents:'read',actions:'read',packages:'read'});
 assert.match(provenance.if,/workflow_run\.conclusion == 'success'/);
 assert.match(provenance.if,/workflow_run\.event == 'push'/);
 // Every job that writes waits on it, and every checkout takes the exact commit it proved.
 const needs=job=>[workflow.jobs[job].needs??[]].flat();
 const upstream=job=>needs(job).flatMap(name=>[name,...upstream(name)]);
 for(const [name,job] of Object.entries(workflow.jobs)) {
  if(name==='provenance') continue;
  assert.ok(upstream(name).includes('provenance'),name);
  for(const step of job.steps.filter(step=>step.uses?.startsWith('actions/checkout@'))) assert.equal(step.with?.ref,'${{ needs.provenance.outputs.sha }}',name);
 }
 assert.equal(workflow.jobs.image.if,"${{ !cancelled() && needs.provenance.result == 'success' && needs.sandbox-index.result == 'success' && needs.plan-board-pin.result == 'success' && needs.plugin-proven.result == 'success' && needs.app-build.result == 'success' && needs.provenance.outputs.tag != '' }}");
 assert.equal(workflow.jobs['install-test'].if,"${{ !cancelled() && needs.provenance.result == 'success' && needs.image.result == 'success' && needs.provenance.outputs.release != '' }}");
 const build=workflow.jobs['app-build'].steps.find(step=>step.id==='build');
 assert.equal(build.with.outputs,'type=image,name=${{ env.IMAGE }},push-by-digest=true,name-canonical=true,push=true');
 // The image carries the version it is published as, which Update ready compares with the newest (#442), and the work
 // sandbox image of the same commit's source, by tag and digest, which a main build's install files pin (#392, #4490).
 assert.deepEqual(build.with['build-args'].trim().split('\n'),['GTMWORKS_VERSION=${{ needs.provenance.outputs.tag }}',
  'GTMWORKS_SANDBOX_IMAGE=${{ needs.sandbox-index.outputs.image }}',
  'GTMWORKS_PLAN_BOARD_IMAGE=${{ needs.plan-board-pin.outputs.image }}','GTMWORKS_PLUGIN_REVISIONS=${{ needs.plugin-proven.outputs.revisions }}']);
 assert.match(readFileSync('Dockerfile','utf8'),/ARG GTMWORKS_VERSION=\n.*GTMWORKS_VERSION=\$GTMWORKS_VERSION/);
 assert.equal(build.with.platforms,'${{ matrix.platform }}');
 // The work sandbox image of the same release is built and pushed beside it (#392, ADR 0059), from its one build file.
 // It is built first, so the app image can record its digest.
 const sandboxBuild=workflow.jobs['sandbox-build'].steps.find(step=>step.id==='sandbox');
 assert.equal(sandboxBuild.with.context,'sandbox');
 assert.equal(sandboxBuild.with.file,'sandbox/Dockerfile');
 assert.equal(sandboxBuild.with.outputs,'type=image,name=${{ env.IMAGE }}-sandbox,push-by-digest=true,name-canonical=true,push=true');
 assert.equal(sandboxBuild.with.platforms,'${{ matrix.platform }}');
 assert.equal(workflow.jobs.image.outputs['sandbox-image'],'${{ needs.sandbox-index.outputs.image }}');
 assert.equal(workflow.jobs.image.outputs['plan-board-image'],'${{ needs.plan-board-pin.outputs.image }}');
 assert.match(runs('image'),/docker manifest inspect "\$IMAGE:\$TAG"/);
 assert.match(runs('image'),/docker manifest inspect "\$IMAGE-sandbox@\$\{SANDBOX_IMAGE##\*@\}"/);
 for(const arch of ['amd64','arm64']) assert.match(runs('image'),new RegExp(arch));
});

// The main image takes over an hour under emulation (arm64 was 55 of the 62.6 minutes of run 51239758834): each
// platform now builds on a runner of its own kind, side by side, pushed by digest with its own cache scope, and a last
// job joins the digests under the tag only once both are pushed.
test('each release image builds each platform on its own kind of runner, and moves its tag only after both digests', () => {
 const platformMatrix=[{arch:'amd64',platform:'linux/amd64',runner:'ubuntu-latest'},
  {arch:'arm64',platform:'linux/arm64',runner:'ubuntu-24.04-arm'}];
 const builds={ 'plan-board-build':{id:'build',name:'${{ env.IMAGE }}-plan-board'},
  'plan-board-main-build':{id:'plan-board-build',name:'${{ env.IMAGE }}-plan-board'},
  'sandbox-build':{id:'sandbox',name:'${{ env.IMAGE }}-sandbox'},
  'app-build':{id:'build',name:'${{ env.IMAGE }}'} };
 for(const [name,{id,name:image}] of Object.entries(builds)) {
  const job=workflow.jobs[name];
  assert.equal(job['runs-on'],'${{ matrix.runner }}',name);
  assert.deepEqual(job.strategy.matrix.include,platformMatrix,name);
  const step=job.steps.find(step=>step.id===id);
  assert.equal(step.uses,'docker/build-push-action@10e90e3645eae34f1e60eeb005ba3a3d33f178e8',name);
  assert.equal(step.with.platforms,'${{ matrix.platform }}',name);
  assert.equal(step.with.outputs,`type=image,name=${image},push-by-digest=true,name-canonical=true,push=true`,name);
  assert.equal(step.with.tags,undefined,`${name} moves no tag before the join`);
  assert.equal(step.with.push,undefined,`${name} pushes only by digest`);
  assert.match(step.with['cache-from'],/^type=gha,scope=release(?:-plan-board|-sandbox)?-\$\{\{ matrix\.arch \}\}$/,name);
  assert.match(step.with['cache-to'],/^type=gha,mode=max,ignore-error=true,scope=release(?:-plan-board|-sandbox)?-\$\{\{ matrix\.arch \}\}$/,name);
  assert.equal(step.with['cache-to'].replace('mode=max,ignore-error=true,',''),step.with['cache-from'],name);
 }
 // The joins need both platform builds (the matrix job succeeds only when both do), and are the only steps that tag.
 const joins={ 'plan-board':{built:'plan-board-build',ref:'ref="$IMAGE-plan-board:$VERSION"',image:'$IMAGE-plan-board'},
  'sandbox-index':{built:'sandbox-build',ref:'ref="$IMAGE-sandbox:source-$TREE"',image:'$IMAGE-sandbox'},
  'image':{built:'app-build',ref:'ref="$IMAGE:$TAG"',image:'$IMAGE'} };
 for(const [join,{built,ref,image}] of Object.entries(joins)) {
  assert.ok([workflow.jobs[join].needs].flat().includes(built),join);
  assert.ok(runs(join).includes(ref),join);
  assert.ok(runs(join).includes('docker buildx imagetools create'),join);
  assert.ok(runs(join).includes('-t "$ref"'),join);
  assert.ok(runs(join).includes(`"${image}@$amd64" "${image}@$arm64"`),join);
 }
 assert.match(runs('plan-board'),/--annotation "index:org\.opencontainers\.image\.revision=\$SHA"/);
 assert.match(runs('plan-board-pin'),/--annotation "index:org\.opencontainers\.image\.revision=\$SHA"/);
 assert.match(runs('plan-board-pin'),/--annotation "index:io\.gtmworks\.plan-board\.tree=\$TREE"/);
 assert.match(runs('image'),/--annotation "index:org\.opencontainers\.image\.revision=\$SHA"/);
 assert.match(runs('image'),/--annotation "index:io\.gtmworks\.plan-board\.image=\$PLAN_BOARD_IMAGE"/);
 assert.ok(runs('plan-board-pin').includes('ref="$IMAGE-plan-board:main"'));
 assert.ok(runs('plan-board-pin').includes('-t "$ref"'));
});

test('the install test pulls with no login and stable moves only afterwards, to the same digest', () => {
 const install=workflow.jobs['install-test'];
 assert.deepEqual(install.needs,['provenance','image']);
 assert.deepEqual(install.permissions,{contents:'read'});
 assert.equal(install.steps.some(step=>/login/.test(step.uses||'')||/docker login/.test(step.run||'')),false);
 assert.match(runs('install-test'),/sh install\.sh/);
 assert.match(runs('install-test'),/ls -A/);
 // The two release files name the work sandbox image of this release, by tag and digest, as they name the app image.
 assert.match(runs('install-test'),/release-assets\.mjs "\$IMAGE:\$TAG@\$DIGEST" release "\$SANDBOX_IMAGE"/);
 assert.match(runs('install-test'),/grep -Fxq "sandbox_image=\$SANDBOX_IMAGE" release\/install\.sh/);
 for(const step of install.steps.filter(step=>/SANDBOX_IMAGE/.test(step.run||''))) assert.equal(step.env.SANDBOX_IMAGE,'${{ needs.image.outputs.sandbox-image }}',step.name);
 // The first push creates the package private; an anonymous read names the one-time fix before the install fails on it.
 const anonymous=install.steps.findIndex(step=>/docker manifest inspect "\$IMAGE@\$DIGEST"/.test(step.run||''));
 const installing=install.steps.findIndex(step=>/sh install\.sh/.test(step.run||''));
 assert.ok(anonymous>=0&&anonymous<installing);
 assert.match(install.steps[anonymous].run,/docker manifest inspect "\$IMAGE-sandbox@\$\{SANDBOX_IMAGE##\*@\}"/);
 assert.match(install.steps[anonymous].run,/::error::/);
 assert.match(install.steps[anonymous].run,/packages\/container\/.*\/settings/);
 assert.match(install.steps[anonymous].run,/Public/);
 assert.doesNotMatch(workflowText,/the package is public/i);
 // The GitHub Release exists only once the install test passed; a re-run of the tag replaces its files.
 const release=workflow.jobs.release;
 assert.deepEqual(release.needs,['provenance','image','install-test','desktop-installer']);
 assert.equal(release.steps.find(step=>/gh release create/.test(step.run||'')).env.TAG_NAME,'${{ needs.provenance.outputs.release }}');
 assert.deepEqual(release.permissions,{contents:'write'});
 const files=release.steps.find(step=>/gh release create/.test(step.run||''))?.run;
 assert.match(files,/gh release create "\$TAG_NAME" release\/docker-compose\.install\.yml release\/install\.sh/);
 assert.match(files,/gh release upload "\$TAG_NAME" release\/docker-compose\.install\.yml release\/install\.sh .*--clobber/);
 // Promotion comes after the Release, one at a time across every tag.
 const promote=workflow.jobs.promote;
 assert.deepEqual(promote.needs,['provenance','image','release']);
 assert.deepEqual(promote.permissions,{contents:'read',packages:'write'});
 assert.deepEqual(promote.concurrency,{group:'release-promote','cancel-in-progress':false});
});

// Runs the promote step with gh and docker replaced: releases, their compose assets and the registry's tags.
function promote(t,{releases,tag}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-promote-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const step=workflow.jobs.promote.steps.find(step=>/stable/.test(step.name||''));
 const image=`ghcr.io/${repository}`;
 const digestOf=version=>`sha256:${version.replace(/\D/g,'').padStart(64,'0')}`;
 const script=`set -eo pipefail
digest_of() { printf 'sha256:%064d' "$(printf '%s' "$1" | tr -dc 0-9)"; }
gh() {
 case "$1 $2" in
  'release list') printf '%s\\n' $RELEASES;;
  'release download') printf 'services:\\n  web:\\n    image: %s:%s@%s\\n  worker:\\n    image: %s:%s@%s\\n' "$IMAGE" "\${3#v}" "$(digest_of "$3")" "$IMAGE" "\${3#v}" "$(digest_of "$3")";;
  *) return 1;;
 esac
}
docker() {
 local d targets name
 printf '%s\\n' "$*" >> "$STATE/log"
 case "$1 $2 $3" in
  'buildx imagetools inspect') if [[ $4 == *@* ]]; then d=\${4#*@}; else d=$(cat "$STATE/\${4##*:}"); fi; printf '{"digest":"%s"}\\n' "$d";;
  'buildx imagetools create') shift 3; targets=(); while [[ $1 == -t ]]; do targets+=("$2"); shift 2; done
   for name in "\${targets[@]}"; do printf '%s' "\${1#*@}" > "$STATE/\${name##*:}"; done;;
 esac
}
${step.run}`;
 const result=spawnSync('bash',['-c',script],{encoding:'utf8',env:{...process.env,IMAGE:image,GITHUB_REPOSITORY:repository,
  RELEASES:releases.join(' '),TAG_NAME:tag,DIGEST:digestOf(tag),GH_TOKEN:'',STATE:directory}});
 const moved=name=>existsSync(join(directory,name))?readFileSync(join(directory,name),'utf8'):null;
 return {result,stable:moved('stable'),latest:moved('latest'),digestOf};
}

test('stable and latest always end on the highest published release, whichever tag finishes last', t => {
 const releases=['v1.2.1','v1.10.0','v1.9.3','v2.0.0-rc1','nightly'];
 // An older version whose run finishes after a newer one, and a hotfix of an older line: neither moves stable back.
 for(const tag of ['v1.9.3','v1.2.1','v1.10.0']) {
  const run=promote(t,{releases,tag});
  assert.equal(run.result.status,0,run.result.stderr);
  assert.equal(run.stable,run.digestOf('v1.10.0'),tag);
  assert.equal(run.latest,run.digestOf('v1.10.0'),tag);
  assert.match(run.result.stdout,new RegExp(`highest release: v1\\.10\\.0 .*@${run.digestOf('v1.10.0')}`));
 }
 const none=promote(t,{releases:['nightly'],tag:'v1.0.0'});
 assert.notEqual(none.result.status,0);
 assert.equal(none.stable,null);
});

// Runs the release job's steps in order with gh replaced by one GitHub Release of TAG_NAME that behaves like an
// immutable one: a draft takes and replaces files, a published release refuses every change.
function githubRelease(t,{state,assets={},corrupt=false,apiError='',desktop=/** @type {Record<string,string>} */({})}={}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-github-release-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const stub=join(directory,'stub'),work=join(directory,'work'),temp=join(directory,'temp');
 for(const path of [join(stub,'assets'),join(work,'release'),temp]) mkdirSync(path,{recursive:true});
 const tested={'docker-compose.install.yml':`services:\n  web:\n    image: ${app}\n`,'install.sh':'#!/bin/sh\necho tested\n'};
 for(const [name,content] of Object.entries(tested)) writeFileSync(join(work,'release',name),content);
 if(Object.keys(desktop).length) mkdirSync(join(work,'desktop-files'));
 for(const [name,content] of Object.entries(desktop)) writeFileSync(join(work,'desktop-files',name),content);
 if(state) writeFileSync(join(stub,'state'),state);
 for(const [name,content] of Object.entries(assets)) writeFileSync(join(stub,'assets',name),content);
 const shim=`gh() {
 printf '%s\\n' "$*" >> "$STUB/log"
 local verb=$2 state= files=() draft= clobber= pattern= out= file
 [[ -f $STUB/state ]] && state=$(cat "$STUB/state")
 if [[ "$*" == "api --paginate repos/$GITHUB_REPOSITORY/releases?per_page=100" ]]; then
  [[ -z $API_ERROR ]] || { echo "gh: $API_ERROR" >&2; return 1; }
  # Two pages, the release of TAG_NAME on the second behind another tag's.
  echo '[{"tag_name":"v0.9.0","draft":false}]'
  case $state in draft) printf '[{"tag_name":"%s","draft":true}]\\n' "$TAG_NAME";; published) printf '[{"tag_name":"%s","draft":false}]\\n' "$TAG_NAME";; *) echo '[]';; esac
  return
 fi
 [[ $1 == release ]] || { echo "unexpected gh $*" >&2; return 1; }
 shift 2
 [[ $1 == "$TAG_NAME" ]] || { echo "unexpected release $1" >&2; return 1; }; shift
 while (($#)); do
  case $1 in
   -R|--title|--notes|--json|--jq) shift 2;;
   --yes) shift;;
   -p) pattern=$2; shift 2;;
   -O) out=$2; shift 2;;
   --draft) draft=true; shift;;
   --draft=false) draft=false; shift;;
   --clobber) clobber=1; shift;;
   --verify-tag) shift;;
   -*) echo "unexpected flag $1" >&2; return 1;;
   *) files+=("$1"); shift;;
  esac
 done
 case $verb in
  view) [[ -n $state ]] || { echo 'release not found' >&2; return 1; }
   for file in "$STUB"/assets/gtmworks-*; do [[ ! -e $file ]] || echo "\${file##*/}"; done;;
  delete-asset) [[ $state == draft ]] || return 1; rm "$STUB/assets/\${files[0]}";;
  create) [[ -z $state ]] || { echo 'HTTP 422: already_exists' >&2; return 1; }
   [[ $draft == true ]] && echo draft > "$STUB/state" || echo published > "$STUB/state"
   for file in "\${files[@]}"; do cp "$file" "$STUB/assets/"; done;;
  upload) [[ $state == draft ]] || { echo 'HTTP 422: Cannot upload assets to an immutable release.' >&2; return 1; }
   for file in "\${files[@]}"; do
    [[ -n $clobber || ! -f $STUB/assets/\${file##*/} ]] || { echo "asset \${file##*/} already exists" >&2; return 1; }
    cp "$file" "$STUB/assets/"
    [[ -z $CORRUPT ]] || echo corrupted >> "$STUB/assets/\${file##*/}"
   done;;
  edit) [[ $state == draft && $draft == false ]] || { echo 'HTTP 422: Cannot modify an immutable release.' >&2; return 1; }
   echo published > "$STUB/state";;
  download) [[ -f $STUB/assets/$pattern ]] || { echo 'no assets match the file pattern' >&2; return 1; }
   if [[ $out == - ]]; then cat "$STUB/assets/$pattern"; else cp "$STUB/assets/$pattern" "$out"; fi;;
  *) return 1;;
 esac
}`;
 const output=join(directory,'output');
 writeFileSync(output,'');
 const outputs=()=>Object.fromEntries(readFileSync(output,'utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)));
 const results=[];
 for(const step of workflow.jobs.release.steps.filter(step=>step.run)) {
  if(step.if) {
   const [,id,name,value]=step.if.match(/^\$\{\{ steps\.([\w-]+)\.outputs\.(\w+) == '(\w+)' \}\}$/)||[];
   assert.ok(id,`${step.name}: unexpected condition ${step.if}`);
   assert.ok(workflow.jobs.release.steps.some(other=>other.id===id),`${step.name}: no step ${id}`);
   if(outputs()[name]!==value) continue;
  }
  const result=spawnSync('bash',['-c',`set -eo pipefail\n${shim}\n${step.run}`],{cwd:work,encoding:'utf8',env:{...process.env,STUB:stub,
   GITHUB_OUTPUT:output,GITHUB_REPOSITORY:repo,RUNNER_TEMP:temp,GH_TOKEN:'',TAG_NAME:'v1.2.3',APP_IMAGE:app,CORRUPT:corrupt?'1':'',API_ERROR:apiError}});
  results.push({name:step.name,...result});
  if(result.status!==0) break;
 }
 const read=name=>existsSync(join(stub,name))?readFileSync(join(stub,name),'utf8'):null;
 const log=(read('log')||'').split('\n').filter(Boolean);
 return {status:results.at(-1)?.status,stdout:results.map(result=>result.stdout).join(''),stderr:results.map(result=>result.stderr).join(''),
  steps:results.map(result=>result.name),log,state:read('state')?.trim()??null,asset:name=>read(join('assets',name)),tested};
}

test('a new GitHub Release gets both files as a draft and is published only once the draft holds the tested files', t => {
 // Published releases are immutable (Omar, 2026-11-13): every file is uploaded to a draft first, then it is published.
 const run=githubRelease(t);
 assert.equal(run.status,0,run.stderr);
 assert.equal(run.state,'published');
 for(const [name,content] of Object.entries(run.tested)) assert.equal(run.asset(name),content,name);
 const at=pattern=>run.log.findIndex(line=>pattern.test(line));
 const created=at(/^release create v1\.2\.3 release\/docker-compose\.install\.yml release\/install\.sh /);
 const published=at(/^release edit v1\.2\.3 .*--draft=false/);
 assert.ok(created>=0,run.log.join('\n'));
 assert.match(run.log[created],/ --draft( |$)/);
 assert.match(run.log[created],new RegExp(`-R ${repo}`));
 assert.ok(published>created,run.log.join('\n'));
 // The draft's files are read back before the publish, and the log names the upload and the publish as two steps.
 for(const name of Object.keys(run.tested)) {
  const read=at(new RegExp(`^release download v1\\.2\\.3 .*-p ${name.replace(/[.]/g,'\\.')}`));
  assert.ok(read>created&&read<published,name);
 }
 assert.equal(run.steps.length,2);
 assert.match(run.steps[0],/draft/i);
 assert.match(run.steps[1],/publish/i);
});

// The Desktop program (#5798): a release carries its installer when desktop/ changed since the last one that does.
test('a release carries the Desktop program\'s installer when this run built one, and is published without it when it did not', t => {
 const desktop={'gtmworks-setup-1.2.3.exe':'an installer','gtmworks-desktop.json':'{"version":"1.2.3"}'};
 for(const given of [{desktop},{desktop,state:'draft'}]) {
  const run=githubRelease(t,given);
  assert.equal(run.status,0,run.stderr);
  assert.equal(run.state,'published');
  for(const [name,content] of Object.entries({...run.tested,...desktop})) assert.equal(run.asset(name),content,name);
 }
 const none=githubRelease(t);
 assert.equal(none.state,'published');
 assert.equal(none.asset('gtmworks-desktop.json'),null);
 // One a failed run left in the draft goes with it: this run built none, so nothing vouches for it.
 const left=githubRelease(t,{state:'draft',assets:desktop});
 assert.deepEqual([left.state,...Object.keys(desktop).map(left.asset)],['published',null,null],left.stderr);
 // A draft that holds another installer than the one built is not published.
 assert.equal(githubRelease(t,{desktop,corrupt:true,state:'draft'}).state,'draft');
 // Whatever becomes of the installer, the release of the install goes on; the main image has no program.
 const outputs={sha,tag:'1.2.3',release:'v1.2.3',addon:''};
 for(const [given,installer] of /** @type {const} */([[{},'success'],[{desktopBuild:false},'skipped'],[{fail:['desktop-source']},'skipped'],[{fail:['desktop-installer']},'failure']])) {
  const run=schedule({outputs,...given});
  assert.deepEqual([run['desktop-installer'],run.release,run.promote],[installer,'success','success'],JSON.stringify(given));
 }
 assert.equal(schedule({outputs:{sha,tag:'main',release:'',addon:''}})['desktop-source'],'skipped');
 assert.equal(workflow.jobs.release.steps.find(step=>step.with?.name==='desktop-files').if,"${{ needs.desktop-installer.result == 'success' }}");
 assert.deepEqual(workflow.jobs['desktop-installer'].permissions,{contents:'read'});
});

test('the installer is built only when desktop/ is another than the last program released was built from', t => {
 const tree='a'.repeat(40), step=workflow.jobs['desktop-source'].steps.find(step=>step.id==='desktop-source');
 const release=(tag,program,more={})=>({tag_name:tag,draft:false,prerelease:false,assets:[{name:'install.sh'},...program?[{name:'gtmworks-desktop.json'}]:[]],...more});
 const decided=(releases,built,error='')=>{
  const directory=mkdtempSync(join(tmpdir(),'gtmworks-desktop-source-')); t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const output=join(directory,'output'); writeFileSync(output,'');
  writeFileSync(join(directory,'releases'),releases.map(page=>JSON.stringify(page)).join('\n'));
  for(const [tag,from] of Object.entries(built)) writeFileSync(join(directory,tag),JSON.stringify({tree:from}));
  const shim=`git() { [[ "$*" == "rev-parse HEAD:desktop" ]] && echo ${tree}; }
gh() { case "$1 $2" in "api --paginate") [[ -z $API_ERROR ]] || return 1; cat "$STUB/releases";; "release download") cat "$STUB/$3";; *) return 1;; esac; }`;
  const ran=spawnSync('bash',['-c',`set -eo pipefail\n${shim}\n${step.run}`],{encoding:'utf8',env:{...process.env,STUB:directory,GITHUB_OUTPUT:output,GITHUB_REPOSITORY:repo,GH_TOKEN:'',API_ERROR:error}});
  return {status:ran.status,build:/^build=true$/m.test(readFileSync(output,'utf8')),tree:/^tree=(.*)$/m.exec(readFileSync(output,'utf8'))?.[1]};
 };
 const same={status:0,build:false,tree}, changed={status:0,build:true,tree}, before='b'.repeat(40);
 // No release carries one yet.
 assert.deepEqual(decided([[release('v0.5.0',false)],[]],{}),changed);
 // The last that carries one is behind releases that carry none, on any page, by version and not by order.
 assert.deepEqual(decided([[release('v0.11.0',false),release('v0.9.0',true)],[release('v0.10.0',true)]],{'v0.10.0':tree,'v0.9.0':before}),same);
 assert.deepEqual(decided([[release('v0.10.0',true),release('v0.9.0',true)]],{'v0.10.0':before,'v0.9.0':tree}),changed);
 // A draft or another tag says nothing, and a list that cannot be read builds nothing and fails its own job alone.
 assert.deepEqual(decided([[release('v0.12.0',true,{draft:true}),release('plan-board-v9.0.0',true),release('v0.10.0',true)]],{'v0.12.0':tree,'plan-board-v9.0.0':tree,'v0.10.0':before}),changed);
 const unread=decided([[]],{},'1'); assert.notEqual(unread.status,0); assert.equal(unread.build,false);
});

test('a re-run finishes the draft a failed run left, replacing its files before publishing it', t => {
 const run=githubRelease(t,{state:'draft',assets:{'install.sh':'#!/bin/sh\necho stale\n'}});
 assert.equal(run.status,0,run.stderr);
 assert.equal(run.state,'published');
 for(const [name,content] of Object.entries(run.tested)) assert.equal(run.asset(name),content,name);
 assert.equal(run.log.some(line=>/^release create /.test(line)),false);
 assert.match(run.log.find(line=>/^release upload /.test(line)),/^release upload v1\.2\.3 release\/docker-compose\.install\.yml release\/install\.sh .*--clobber/);
});

test('a draft that does not hold the tested files is never published', t => {
 const run=githubRelease(t,{corrupt:true,state:'draft'});
 assert.notEqual(run.status,0);
 assert.equal(run.state,'draft');
 assert.match(run.stderr,/::error::/);
 assert.equal(run.log.some(line=>/^release edit /.test(line)),false);
});

test('a release published after its run started, or a releases list that cannot be read, stops the run unchanged', t => {
 // A re-run of a published release never reaches this job (provenance builds nothing for it). Reaching it published
 // means it was published while this run built, so this run's image is not that release's: nothing is changed.
 const assets={'docker-compose.install.yml':'services:\n  web:\n    image: published\n','install.sh':'#!/bin/sh\necho published\n'};
 const published=githubRelease(t,{state:'published',assets});
 const unreadable=githubRelease(t,{apiError:'HTTP 502: Bad Gateway'});
 for(const [name,run] of Object.entries({published,unreadable})) {
  assert.notEqual(run.status,0,name);
  assert.match(run.stderr,/::error::|HTTP 502/,name);
  assert.deepEqual(run.log.filter(line=>/^release (create|upload|edit|delete) /.test(line)),[],name);
  assert.equal(run.steps.length,1,name);
 }
 assert.match(published.stderr,/::error::v1\.2\.3 was published after this run started/);
 for(const [name,content] of Object.entries(assets)) assert.equal(published.asset(name),content,name);
 assert.equal(unreadable.state,null);
});

// Decides which release jobs GitHub runs from provenance's outputs, plan-board-main's when a main Add-on is built,
// sandbox-source's when the work sandbox is (#4490), and the jobs that fail. A job whose condition has no status function runs only when every job above it, at any depth, succeeded,
// as on GitHub: a job skipped far above skips it, even when the job between them ran (#4343).
const above=name=>[...new Set([workflow.jobs[name].needs??[]].flat().flatMap(need=>[need,...above(need)]))];
const statusFunction=/\b(always|cancelled|success|failure)\(\)/;
const laterJobs=['plan-board-build','plan-board','main-again','plan-board-main','plan-board-main-build','plan-board-pin','sandbox-source','sandbox-build','sandbox-index','plugin-choice','plugin-proof','plugin-proven','app-build','image','image-skipped','install-test','desktop-source','desktop-installer','release','promote'];
function schedule({outputs,addonBuild=false,sandboxBuild=true,desktopBuild=true,fail=[],cancelled=false}) {
 const results={provenance:fail.includes('provenance')?'failure':'success'};
 const jobOutputs={provenance:results.provenance==='success'?outputs:{}};
 for(const name of laterJobs) {
  const job=workflow.jobs[name],needs=[job.needs??[]].flat();
  const condition=(job.if??'${{ success() }}').match(/^\$\{\{ (.*) \}\}$/s)?.[1];
  assert.ok(condition,`${name}: ${job.if}`);
  const succeeded=above(name).every(need=>results[need]==='success');
  const value=reference=>{
   const [,need,field,output]=reference.match(/^needs\.([\w-]+)\.(result|outputs\.(\w+))$/);
   assert.ok(needs.includes(need),`${name} reads ${need}, which it does not need`);
   return JSON.stringify(field==='result'?results[need]:jobOutputs[need][output]??'');
  };
  const script=condition.replace(/needs\.[\w-]+\.(?:result|outputs\.\w+)/g,value)
   .replace(/\b(always|cancelled|success|failure)\(\)/g,(_,fn)=>String({always:true,cancelled,success:succeeded,failure:above(name).some(need=>results[need]==='failure')}[fn]))
   .replace(/([!=])=/g,'$1==');
  const runs=(statusFunction.test(condition)||succeeded)&&new Function(`return (${script});`)();
  // image-skipped only ever fails: it is the red end of a run that published no image.
  results[name]=runs?(fail.includes(name)||name==='image-skipped'?'failure':'success'):'skipped';
  jobOutputs[name]=results[name]==='success'&&(name==='plan-board-main'&&addonBuild||name==='sandbox-source'&&sandboxBuild||name==='desktop-source'&&desktopBuild)?{build:'true'}:{};
 }
 return Object.fromEntries(laterJobs.map(name=>[name,results[name]]));
}

test('a published release builds and tags nothing on a re-run, and still promotes', () => {
 assert.deepEqual(Object.keys(workflow.jobs),['provenance',...laterJobs]);
 const tag={sha,tag:'1.2.3',release:'v1.2.3',addon:''},published={sha,tag:'',release:'v1.2.3',addon:''},main={sha,tag:'main',release:'',addon:''};
 const all=(result,changes={})=>({...Object.fromEntries(laterJobs.map(name=>[name,result])),...changes});
 assert.deepEqual(schedule({outputs:published}),all('skipped',{promote:'success'}));
 // A new or interrupted (draft) release builds, tests, publishes and promotes; main only builds.
 assert.deepEqual(schedule({outputs:tag}),all('success',{'plan-board-build':'skipped','plan-board':'skipped','main-again':'skipped','plan-board-main-build':'skipped','image-skipped':'skipped'}));
 // A Plan board Add-on tag builds its image alone (#1546), then runs the newest refused main release again (#2895); a
 // re-run of a published version builds nothing, and a failed build runs nothing again.
 assert.deepEqual(schedule({outputs:{sha,tag:'',release:'',addon:'0.1.0'}}),all('skipped',{'plan-board-build':'success','plan-board':'success','main-again':'success'}));
 assert.deepEqual(schedule({outputs:{sha,tag:'',release:'',addon:'0.1.0'},fail:['plan-board']}),all('skipped',{'plan-board-build':'success','plan-board':'failure'}));
 assert.deepEqual(schedule({outputs:{sha,tag:'',release:'',addon:''}}),all('skipped'));
 assert.deepEqual(schedule({outputs:main}),all('skipped',{'plan-board-main':'success','plan-board-pin':'success','sandbox-source':'success','sandbox-build':'success','sandbox-index':'success','plugin-choice':'success','plugin-proof':'success','plugin-proven':'success','app-build':'success',image:'success'}));
 // Every failure, cancellation or empty answer stops promotion.
 assert.deepEqual(schedule({outputs:tag,fail:['image']}),all('success',{'plan-board-build':'skipped','plan-board':'skipped','main-again':'skipped','plan-board-main-build':'skipped','image-skipped':'skipped',image:'failure','install-test':'skipped','release':'skipped',promote:'skipped'}));
 assert.deepEqual(schedule({outputs:tag,fail:['install-test']}),all('success',{'plan-board-build':'skipped','plan-board':'skipped','main-again':'skipped','plan-board-main-build':'skipped','image-skipped':'skipped','install-test':'failure','release':'skipped',promote:'skipped'}));
 assert.deepEqual(schedule({outputs:tag,fail:['release']}),all('success',{'plan-board-build':'skipped','plan-board':'skipped','main-again':'skipped','plan-board-main-build':'skipped','image-skipped':'skipped',release:'failure',promote:'skipped'}));
 for(const outputs of [published,tag,{}]) assert.deepEqual(schedule({outputs,fail:['provenance']}),all('skipped'));
 assert.deepEqual(schedule({outputs:published,cancelled:true}),all('skipped'));
 assert.deepEqual(schedule({outputs:{sha:'',tag:'',release:'',addon:''}}),all('skipped'));
});

// A job far above that GitHub skips also skips every job below it whose condition has no status function, even below a job
// that allowed for the skip: main published no image for 8 green runs while addons/plan-board was unchanged (#4343).
test('a skipped job above a job that ran never skips the jobs below, and every one still requires each job it needs (#4343)', () => {
 const condition=name=>workflow.jobs[name].if??'';
 // A job is exposed when a job with a condition of its own can be skipped above one that runs all the same.
 const exposed=laterJobs.filter(name=>above(name).some(middle=>statusFunction.test(condition(middle))&&above(middle).some(top=>condition(top))));
 for(const name of ['app-build','image','install-test','release']) assert.ok(exposed.includes(name),name);
 // promote also runs for a published release that is run again, image-skipped is about a skipped need, and plugin-proven
 // leaves out by name a plugin whose proof did not run (#5815): each reads the results of its needs in its own way, which
 // the schedules here and below prove.
 for(const name of exposed) assert.match(condition(name),statusFunction,name);
 for(const name of exposed.filter(name=>!['promote','image-skipped','plugin-proven'].includes(name))) {
  assert.match(condition(name),/^\$\{\{ !cancelled\(\) && /,name);
  assert.doesNotMatch(condition(name),/\|\|/,name);
  // The Desktop program's installer is waited for and never required (#5798).
  for(const need of [workflow.jobs[name].needs].flat().filter(need=>need!=='desktop-installer')) assert.ok(condition(name).includes(` && needs.${need}.result == 'success'`),`${name} does not require ${need}`);
 }
});

test('a main run publishes its image whether or not the Add-on is built, and one that skips the image ends red (#4343)', () => {
 const main={sha,tag:'main',release:'',addon:''},tag={sha,tag:'1.2.3',release:'v1.2.3',addon:''};
 for(const addonBuild of [false,true]) {
  const run=schedule({outputs:main,addonBuild});
  assert.equal(run['plan-board-main-build'],addonBuild?'success':'skipped');
  for(const name of ['plan-board-pin','app-build','image']) assert.equal(run[name],'success',`${name}, Add-on built: ${addonBuild}`);
  for(const name of ['image-skipped','install-test','release','promote']) assert.equal(run[name],'skipped',`${name}, Add-on built: ${addonBuild}`);
 }
 // Nor does it matter whether the work sandbox is built or pinned again, for main and for a tag (#4490).
 for(const outputs of [main,tag]) for(const sandboxBuild of [false,true]) {
  const run=schedule({outputs,sandboxBuild});
  assert.equal(run['sandbox-build'],sandboxBuild?'success':'skipped');
  for(const name of ['sandbox-index','app-build','image']) assert.equal(run[name],'success',`${name}, work sandbox built: ${sandboxBuild}`);
  assert.equal(run['image-skipped'],'skipped');
 }
 // A failed job above still stops the image and all after it, and the run says no image was published.
 for(const outputs of [main,tag]) for(const failed of ['plan-board-main','plan-board-main-build','plan-board-pin','sandbox-source','sandbox-build','sandbox-index','plugin-choice','plugin-proven','app-build']) {
  if(outputs===tag&&failed==='plan-board-main-build') continue; // Runs for main alone.
  const run=schedule({outputs,addonBuild:outputs===main,fail:[failed]});
  assert.equal(run[failed],'failure');
  for(const name of ['image','install-test','release','promote']) assert.equal(run[name],'skipped',`${name} after ${failed}`);
  assert.equal(run['image-skipped'],'failure',failed);
 }
 // No proof of an earlier plugin holds a release back, whatever became of it (#5815).
 for(const outputs of [main,tag]) assert.equal(schedule({outputs,fail:['plugin-proof']}).image,'success');
 // Cancelled, it publishes nothing and adds no failure of its own.
 for(const name of ['app-build','image','image-skipped']) assert.equal(schedule({outputs:main,cancelled:true})[name],'skipped',name);
 const guard=workflow.jobs['image-skipped'];
 assert.deepEqual(guard.permissions,{});
 const ended=spawnSync('bash',['-c',guard.steps[0].run],{encoding:'utf8',env:{...process.env,IMAGE:`ghcr.io/${repository}`,TAG:'main'}});
 assert.equal(ended.status,1);
 assert.match(ended.stderr,/::error::.*:main was not published/);
});

test('provenance names a published release with no image tag, only after proving it, and fails on an unreadable list', t => {
 const published=pages([{tag_name:'v1.2.2',draft:false}],[{tag_name:'v1.2.3',draft:false}]);
 const proven=provenance(t,{files:{...reviewedTag(),releases:published}});
 assert.equal(proven.result.status,0,proven.result.stderr);
 assert.deepEqual(proven.outputs,{sha,tag:'',release:'v1.2.3',addon:'',before:''});
 assert.match(proven.result.stdout,/::notice::v1\.2\.3 is already published/);
 assert.match(proven.calls,new RegExp(`--paginate repos/${repo}/releases\\?per_page=100`));
 // A draft is not published: an interrupted release is built, tested and published again.
 const draft=provenance(t,{files:{...reviewedTag(),releases:pages([{tag_name:'v1.2.3',draft:true}])}});
 assert.deepEqual(draft.outputs,{sha,tag:'1.2.3',release:'v1.2.3',addon:'',before:''});
 // A list that cannot be read, or a published release of an unproven commit, names nothing.
 for(const files of [{...reviewedTag(),releases:undefined},{...reviewedTag(),releases:published,'jobs-7':pages({jobs:[{name:'check',conclusion:'failure'}]})}]) {
  const refused=provenance(t,{files});
  assert.notEqual(refused.result.status,0);
  assert.deepEqual(refused.outputs,{});
 }
 // Main never reads the releases.
 const main=provenance(t,{path:'.github/workflows/ci.yml',branch:'main',files:{...reviewedTag(),main:{sha},releases:published}});
 assert.deepEqual(main.outputs,{sha,tag:'main',release:'',addon:'',before:''});
 assert.doesNotMatch(main.calls,/releases/);
});

test('the install guide says releases are uploaded as a draft, published once, and never replaced', () => {
 const releases=readFileSync('docs/install.md','utf8').split(/^## Releases$/m)[1]?.split(/^## /m)[0];
 assert.match(releases,/immutable/);
 assert.match(releases,/draft/);
 assert.match(releases,/new\s+release/);
 assert.match(releases,/neither\s+rebuilds\s+nor\s+re-tags/);
});

test('the release workflow takes nothing from the run that started it but the identifiers provenance checks', () => {
 // That run may be one an unreviewed commit wrote. Its fields reach a script only through the provenance step's env,
 // never inline in a script, and no artifact or output of that run is read.
 const fields=/github\.event\.workflow_run\.(\w+)/g;
 const used=[];
 for(const [name,job] of Object.entries(workflow.jobs)) {
  for(const match of JSON.stringify({...job,if:undefined}).matchAll(fields)) used.push(`${name}:${match[1]}`);
  for(const step of job.steps) {
   assert.doesNotMatch(step.run||'',/\$\{\{/,`${name}: ${step.name||step.uses} puts an expression inline in a script`);
   if(step.uses?.startsWith('actions/download-artifact@')) {
    assert.equal(step.with?.['run-id'],undefined,name);
    assert.equal(step.with?.['github-token'],undefined,name);
   }
  }
 }
 assert.deepEqual(used.sort(),['provenance:event','provenance:head_branch','provenance:head_sha','provenance:path']);
 assert.equal(Object.keys(workflow.jobs.provenance.steps.find(step=>step.id==='provenance').env).filter(key=>key!=='GH_TOKEN').length,4);
 assert.doesNotMatch(workflowText,/artifacts_url|workflow_run\.id\b|logs_url/);
});

// Runs the provenance step with gh replaced by GitHub's API answers from files; a list answer is a stream of pages.
const repo=repository,sha='1'.repeat(40),other='2'.repeat(40);
const ghShim=`gh() {
 [[ $1 == api ]] || return 1; shift
 printf '%s\\n' "$*" >> "$STUB/calls"
 [[ $1 == --paginate ]] && shift
 local url=$1 file; shift
 case "$url" in
  */git/ref/tags/*) file=ref;;
  */git/tags/*) file=annotated;;
  */compare/*) file=compare;;
  */releases'?'*) file=releases;;
  */actions/workflows/ci.yml/runs'?'*) file=runs;;
  */actions/runs/*/jobs'?'*) file=\${url#*/actions/runs/}; file=jobs-\${file%%/*};;
  *) echo "unexpected gh api $url" >&2; return 1;;
 esac
 [[ -f $STUB/$file ]] || { echo "gh: HTTP 404 $url" >&2; return 1; }
 if [[ \${1:-} == --jq ]]; then jq -r "$2" "$STUB/$file"; else cat "$STUB/$file"; fi
}`;
// The registry's answer for the published main image: its raw index, `not found`, or another error.
const registryShim=`docker() {
 [[ "$1 $2 $3 $4" == "buildx imagetools inspect --raw" ]] || return 1
 printf '%s\\n' "$*" >> "$STUB/calls"
 if [[ -f $STUB/published ]]; then cat "$STUB/published"; return; fi
 if [[ -f $STUB/registry-error ]]; then cat "$STUB/registry-error" >&2; return 1; fi
 echo "ERROR: $5: not found" >&2; return 1
}`;
const publishedIndex=revision=>JSON.stringify({mediaType:'application/vnd.oci.image.index.v1+json',manifests:[],...(revision?{annotations:{'org.opencontainers.image.revision':revision}}:{})});
const ciRun=(id,changes={})=>({id,head_sha:sha,event:'push',head_branch:'main',head_repository:{full_name:repo},conclusion:'success',...changes});
const pages=(...list)=>list.map(page=>JSON.stringify(page)).join('\n');
function reviewedTag() {
 return {
  ref:{object:{type:'commit',sha}},
  compare:{status:'ahead'},
  // Decoys first; the proving run is on the second page.
  runs:pages({workflow_runs:[ciRun(5,{event:'pull_request'}),ciRun(6,{conclusion:'failure'}),ciRun(8,{head_repository:{full_name:'someone/gtmworks'}})]},
   {workflow_runs:[ciRun(7)]}),
  'jobs-5':{jobs:[{name:'check',conclusion:'success'}]},
  'jobs-6':{jobs:[{name:'check',conclusion:'success'}]},
  'jobs-8':{jobs:[{name:'check',conclusion:'success'}]},
  'jobs-7':pages({jobs:[{name:'static',conclusion:'success'}]},{jobs:[{name:'check',conclusion:'success'}]}),
  // Not published yet: an older release, and this tag's draft.
  releases:pages([{tag_name:'v1.2.2',draft:false}],[{tag_name:'v1.2.3',draft:true}]),
 };
}
function provenance(t,{path='.github/workflows/release-tag.yml',branch='v1.2.3',head=sha,event='push',files=reviewedTag()}={}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-provenance-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const [name,content] of Object.entries(files)) if(content!==undefined) writeFileSync(join(directory,name),typeof content==='string'?content:JSON.stringify(content));
 const output=join(directory,'output');
 writeFileSync(output,'');
 const workspace=join(directory,'workspace'),runnerTemp=join(directory,'runner-temp');
 mkdirSync(workspace);
 mkdirSync(runnerTemp);
 const step=workflow.jobs.provenance.steps.find(step=>step.id==='provenance');
 const result=spawnSync('bash',['-c',`set -eo pipefail\n${ghShim}\n${registryShim}\n${step.run}`],{encoding:'utf8',env:{...process.env,STUB:directory,
  GITHUB_OUTPUT:output,GITHUB_REPOSITORY:repo,GH_TOKEN:'',WORKFLOW_PATH:path,EVENT:event,HEAD_BRANCH:branch,HEAD_SHA:head,IMAGE:`ghcr.io/${repository}`,
  RUNNER_TEMP:runnerTemp},cwd:workspace});
 // The step leaves its working directory as it found it: a file written there would land in the checkout (#1401).
 assert.deepEqual(readdirSync(workspace),[],'the provenance step writes nothing into its working directory');
 const outputs=Object.fromEntries(readFileSync(output,'utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)));
 const calls=existsSync(join(directory,'calls'))?readFileSync(join(directory,'calls'),'utf8'):'';
 return {result,outputs,calls};
}

test('a tag publishes only its exact commit, reviewed onto main and passed by the required CI check on a main push', t => {
 const step=workflow.jobs.provenance.steps.find(step=>step.id==='provenance');
 assert.equal(step.env.HEAD_SHA,'${{ github.event.workflow_run.head_sha }}');
 assert.equal(step.env.HEAD_BRANCH,'${{ github.event.workflow_run.head_branch }}');
 assert.equal(step.env.WORKFLOW_PATH,'${{ github.event.workflow_run.path }}');
 for(const [name,output] of [['sha','sha'],['tag','tag'],['release','release'],['addon','addon']]) assert.equal(workflow.jobs.provenance.outputs[name],`\${{ steps.provenance.outputs.${output} }}`);
 const proven=provenance(t);
 assert.equal(proven.result.status,0,proven.result.stderr);
 assert.deepEqual(proven.outputs,{sha,tag:'1.2.3',release:'v1.2.3',addon:'',before:''});
 assert.match(proven.result.stdout,/CI run 7/);
 // Every list is read page by page for this exact commit, and the jobs of the run's latest attempt only.
 assert.match(proven.calls,new RegExp(`--paginate repos/${repo}/actions/workflows/ci\\.yml/runs\\?event=push&branch=main&head_sha=${sha}&per_page=100`));
 assert.match(proven.calls,new RegExp(`--paginate repos/${repository}/actions/runs/7/jobs\\?filter=latest&per_page=100`));
 assert.match(proven.calls,new RegExp(`compare/${sha}\\.\\.\\.main`));
 // An annotated tag is followed to its commit.
 const annotated=provenance(t,{files:{...reviewedTag(),ref:{object:{type:'tag',sha:other}},annotated:{object:{type:'commit',sha}}}});
 assert.equal(annotated.result.status,0,annotated.result.stderr);
 assert.equal(annotated.outputs.sha,sha);
});

test('an unreviewed, moved, unchecked or malformed tag publishes nothing', t => {
 const refused=(name,options)=>{
  const run=provenance(t,options);
  assert.notEqual(run.result.status,0,name);
  assert.deepEqual(run.outputs,{},name);
  assert.match(run.result.stderr,/::error::/,name);
  return run;
 };
 const files=changes=>({...reviewedTag(),...changes});
 // A commit that never reached main: a side branch, or main moved on without it.
 refused('diverged',{files:files({compare:{status:'diverged'}})});
 refused('behind',{files:files({compare:{status:'behind'}})});
 // The tag was moved to another commit, or a re-run of a run whose tag has moved since.
 refused('moved',{files:files({ref:{object:{type:'commit',sha:other}}})});
 refused('tag gone',{files:files({ref:undefined})});
 // CI never passed for it as a push to main: only decoys, the check job failed on the latest attempt, or no check job.
 refused('decoys only',{files:files({runs:reviewedTag().runs.split('\n')[0]})});
 refused('check failed',{files:files({'jobs-7':pages({jobs:[{name:'check',conclusion:'failure'}]})})});
 refused('no check job',{files:files({'jobs-7':pages({jobs:[{name:'static',conclusion:'success'}]})})});
 refused('check skipped',{files:files({'jobs-7':pages({jobs:[{name:'check',conclusion:'skipped'}]})})});
 refused('another commit',{files:files({runs:pages({workflow_runs:[ciRun(7,{head_sha:other})]})})});
 refused('no tag name',{branch:'v1.2'});
 refused('a branch',{branch:'release'});
 refused('another workflow',{path:'.github/workflows/other.yml'});
 refused('short sha',{head:'abc123'});
});

test('main publishes the newest commit whose required CI check passed, even after main moved on, and never an older one over a newer (#448)', t => {
 const ci={path:'.github/workflows/ci.yml',branch:'main'};
 // main has moved on since this commit (main: other); the published image is older than it (compare: ahead).
 const files=changes=>({...reviewedTag(),main:{sha:other},compare:{status:'ahead'},published:publishedIndex('3'.repeat(40)),...changes});
 const proven=provenance(t,{...ci,files:files()});
 assert.equal(proven.result.status,0,proven.result.stderr);
 assert.deepEqual(proven.outputs,{sha,tag:'main',release:'',addon:'',before:'3'.repeat(40)});
 assert.match(proven.calls,new RegExp(`compare/${'3'.repeat(40)}\\.\\.\\.${sha}`),'the published commit is compared with this one');
 assert.match(proven.calls,new RegExp(`buildx imagetools inspect --raw ghcr\\.io/${repository}:main`));
 // Nothing published yet, or an image from before the revision was recorded: this commit is published.
 for(const [name,changes] of [['no image',{published:undefined}],['no revision',{published:publishedIndex(null)}]]) {
  const run=provenance(t,{...ci,files:files(changes)});
  assert.equal(run.result.status,0,`${name}: ${run.result.stderr}`);
  assert.deepEqual(run.outputs,{sha,tag:'main',release:'',addon:'',before:''},name);
 }
 // The same commit again (a re-run), or one older than the published one: nothing is published, without failing.
 for(const [name,changes] of [['identical',{published:publishedIndex(sha),compare:{status:'identical'}}],['older',{compare:{status:'behind'}}],['diverged',{compare:{status:'diverged'}}]]) {
  const run=provenance(t,{...ci,files:files(changes)});
  assert.equal(run.result.status,0,`${name}: ${run.result.stderr}`);
  assert.deepEqual(run.outputs,{sha:'',tag:'',release:'',addon:'',before:''},name);
  assert.match(run.result.stdout,/::notice::/,name);
 }
 // A registry answer that cannot be read stops the release rather than reading as unpublished.
 const unreadable=provenance(t,{...ci,files:files({published:undefined,'registry-error':'ERROR: unauthorized'})});
 assert.notEqual(unreadable.result.status,0);
 assert.deepEqual(unreadable.outputs,{});
 const failed=provenance(t,{...ci,files:files({'jobs-7':pages({jobs:[{name:'check',conclusion:'failure'}]})})});
 assert.notEqual(failed.result.status,0);
 assert.deepEqual(failed.outputs,{});
 const branch=provenance(t,{path:'.github/workflows/ci.yml',branch:'feature',files:files()});
 assert.notEqual(branch.result.status,0);
});

test('the main image records its commit, which the next main release reads back (#448)', () => {
 const image=workflow.jobs.image,join=image.steps.find(step=>step.id==='index');
 // And the Plan board Add-on it pins, which Update ready compares with the install's own (#3410).
 assert.equal(join.env.SHA,'${{ needs.provenance.outputs.sha }}');
 assert.equal(join.env.PLAN_BOARD_IMAGE,'${{ needs.plan-board-pin.outputs.image }}');
 assert.match(join.run,/--annotation "index:org\.opencontainers\.image\.revision=\$SHA"/);
 assert.match(join.run,/--annotation "index:io\.gtmworks\.plan-board\.image=\$PLAN_BOARD_IMAGE"/);
 // Provenance reads the published main image, so it logs in to read packages and nothing more.
 assert.deepEqual(workflow.jobs.provenance.permissions,{contents:'read',actions:'read',packages:'read'});
 assert.ok(workflow.jobs.provenance.steps.some(step=>step.uses?.startsWith('docker/login-action@')));
});

// GitHub's expression syntax for the concurrency group, read as JavaScript: && and || return a value, as GitHub's do.
const groupOf=run=>new Function('github','format',`return ${workflow.concurrency.group.replace(/^release-\$\{\{|\}\}$/g,'').trim()};`)(
 {event:{workflow_run:run}},(text,...values)=>text.replace(/\{(\d+)\}/g,(_,index)=>values[index]));
test('a CI run on another branch never enters the main release group, so it never replaces a pending main release (#448)', () => {
 const ci={path:'.github/workflows/ci.yml',event:'push',head_branch:'main',head_sha:sha};
 assert.equal(groupOf(ci),'main');
 for(const run of [{...ci,event:'pull_request',head_branch:'fix/one'},{...ci,event:'pull_request',head_branch:'main'},{...ci,event:'workflow_dispatch'},{...ci,head_branch:'spec/x'}])
  assert.notEqual(groupOf(run),'main',JSON.stringify(run));
 // Two pull requests' runs never share a group either, so neither waits for the other.
 assert.notEqual(groupOf({...ci,event:'pull_request',head_branch:'a'}),groupOf({...ci,event:'pull_request',head_branch:'b'}));
 // A tag's release keeps its own group.
 assert.equal(groupOf({path:'.github/workflows/release-tag.yml',event:'push',head_branch:'v1.2.3',head_sha:sha}),'v1.2.3');
 assert.equal(workflow.concurrency['cancel-in-progress'],false);
});

// #1219: a group's head commit has two CI runs: the group's, on a gh-readonly-queue branch with the merge_group event,
// and the push that moves main to it. Only the push run proves it; a commit inside a group of several may have none (#1324).
test('a commit that came through the merge queue is proven by its push to main, never by its group\'s run (#1219)', t => {
 const ci={path:'.github/workflows/ci.yml',branch:'main'};
 const queue=`gh-readonly-queue/main/pr-12-${other}`;
 // Decoys that each miss one condition: the group's own run, a merge_group run named main, a push run on the queue branch.
 const decoys=[ciRun(9,{event:'merge_group',head_branch:queue}),ciRun(10,{event:'merge_group'}),ciRun(11,{head_branch:queue})];
 const green={jobs:[{name:'check',conclusion:'success'}]};
 const files=runs=>({...reviewedTag(),published:publishedIndex(other),runs,'jobs-9':green,'jobs-10':green,'jobs-11':green});
 const proven=provenance(t,{...ci,files:files(pages({workflow_runs:decoys},{workflow_runs:[ciRun(7)]}))});
 assert.equal(proven.result.status,0,proven.result.stderr);
 assert.deepEqual(proven.outputs,{sha,tag:'main',release:'',addon:'',before:'2'.repeat(40)});
 assert.match(proven.result.stdout,/CI run 7 on a push to main/);
 assert.doesNotMatch(proven.calls,/actions\/runs\/(9|10|11)\//,'no group run is read as proof');
 // The group's green runs alone prove nothing.
 const alone=provenance(t,{...ci,files:files(pages({workflow_runs:decoys}))});
 assert.notEqual(alone.result.status,0);
 assert.deepEqual(alone.outputs,{});
 // The group's run starting the step itself is refused there, and it takes no place in main's release group.
 const started=provenance(t,{path:ci.path,branch:queue,event:'merge_group',files:files(pages({workflow_runs:[ciRun(7)]}))});
 assert.notEqual(started.result.status,0);
 assert.match(started.result.stderr,/only a push starts a release, not merge_group/);
 assert.notEqual(groupOf({path:ci.path,event:'merge_group',head_branch:queue,head_sha:sha}),'main');
});

test('the install guide names the one-time step that makes the private package public, and backing up before an update', () => {
 const releases=readFileSync('docs/install.md','utf8').split(/^## Releases$/m)[1]?.split(/^## /m)[0];
 assert.ok(releases,'docs/install.md has a Releases section');
 assert.match(releases,/private/);
 assert.match(releases,/Change visibility/);
 assert.match(releases,/re-run/i);
 assert.match(releases,/[Bb]ack up before/);
});

test('the install guide says the release workflow relies on the active admin-only tag ruleset, not a credential', () => {
 const releases=readFileSync('docs/install.md','utf8').split(/^## Releases$/m)[1]?.split(/^## /m)[0];
 assert.match(releases,/`release tags: admins only`/);
 assert.match(releases,/\bactive\b[^.]*ruleset|ruleset[^.]*\bactive\b/);
 assert.match(releases,/`v\*`/);
 assert.match(releases,/admins?\b[^.]*(creat|mov|delet)/i);
});

test('the release workflow writes packages with the job token only and runs on standard runners', () => {
 assert.deepEqual(workflow.jobs.image.permissions,{contents:'read',packages:'write'});
 const secrets=workflowText.split('\n').filter(line=>/\bsecrets\./.test(line)&&!/\bsecrets\.GITHUB_TOKEN\b/.test(line));
 assert.deepEqual(secrets,[]);
 const platformJobs=['plan-board-build','plan-board-main-build','sandbox-build','app-build'];
 for(const [name,job] of Object.entries(workflow.jobs)) {
  if(platformJobs.includes(name)) {
   assert.equal(job['runs-on'],'${{ matrix.runner }}',name);
   for(const entry of job.strategy.matrix.include) assert.equal(entry.runner,entry.arch==='arm64'?'ubuntu-24.04-arm':'ubuntu-latest',`${name} ${entry.arch}`);
  } else assert.equal(job['runs-on'],name==='desktop-installer'?'windows-latest':'ubuntu-latest',name);
 }
});

test('every action the release runs is pinned to a reviewed commit, named by its exact release tag', () => {
 // A tag such as @v6 can be moved upstream to any code, which would then run with packages or contents write and could
 // push another image. The install test feeds the published Release, so its actions are pinned too. Each commit is the
 // one the tag named when reviewed (git ls-remote --tags, 2026-11-13); changing one is a reviewed edit of this list.
 const reviewed={
  'actions/checkout':['11d5960a326750d5838078e36cf38b85af677262','v4.4.0'],
  'actions/setup-node':['49933ea5288caeca8642d1e84afbd3f7d6820020','v4.4.0'],
  'actions/upload-artifact':['ea165f8d65b6e75b540449e92b4886f43607fa02','v4.6.2'],
  'actions/download-artifact':['d3f86a106a0bac45b974a628896c90dbdf5c8093','v4.3.0'],
  'docker/setup-buildx-action':['8d2750c68a42422c14e847fe6c8ac0403b4cbd6f','v3.12.0'],
  'docker/login-action':['c94ce9fb468520275223c153574b00df6fe4bcc9','v3.7.0'],
  'docker/build-push-action':['10e90e3645eae34f1e60eeb005ba3a3d33f178e8','v6.19.2'],
 };
 const lines=workflowText.split('\n').filter(line=>/^\s*(- )?uses:/.test(line));
 assert.equal(lines.length,Object.values(workflow.jobs).flatMap(job=>job.steps.filter(step=>step.uses)).length);
 for(const line of lines) {
  const [,action,sha,tag]=line.match(/uses: ([\w-]+\/[\w-]+)@(\S+)(?: # (\S+))?$/)||[];
  assert.deepEqual([sha,tag],reviewed[action],`${line.trim()} is not pinned to its reviewed commit and tag`);
 }
 for(const job of ['image','release','promote']) assert.ok(workflow.jobs[job].steps.some(step=>step.uses),job);
});

// The Plan board Add-on's image (#1546): its own tag publishes it once, and every gtmworks release pins the version the
// catalogue offers by digest, refusing one that is not published.
test('a plan-board-vX.Y.Z tag is proven as a release tag is, and names only the Add-on version to build', t => {
 const proven=provenance(t,{branch:'plan-board-v0.1.0'});
 assert.equal(proven.result.status,0,proven.result.stderr);
 assert.deepEqual(proven.outputs,{sha,tag:'',release:'',addon:'0.1.0',before:''});
 assert.match(proven.calls,new RegExp(`git/ref/tags/plan-board-v0\\.1\\.0`));
 assert.match(proven.calls,new RegExp(`buildx imagetools inspect --raw ghcr\\.io/${repository}-plan-board:0\\.1\\.0`));
 assert.doesNotMatch(proven.calls,/releases\?/,'an Add-on tag reads no GitHub Release');
 // A re-run of a published version builds and tags nothing; a registry that cannot be read stops the run.
 const again=provenance(t,{branch:'plan-board-v0.1.0',files:{...reviewedTag(),published:publishedIndex(sha)}});
 assert.equal(again.result.status,0,again.result.stderr);
 assert.deepEqual(again.outputs,{sha,tag:'',release:'',addon:'',before:''});
 assert.match(again.result.stdout,/::notice::the Plan board Add-on 0\.1\.0 is already published/);
 const first=provenance(t,{branch:'plan-board-v0.1.0',files:{...reviewedTag(),'registry-error':'ERROR: denied: denied'}});
 assert.deepEqual(first.outputs,{sha,tag:'',release:'',addon:'0.1.0',before:''},'a package that does not exist yet is unpublished');
 const unreadable=provenance(t,{branch:'plan-board-v0.1.0',files:{...reviewedTag(),'registry-error':'ERROR: unauthorized'}});
 assert.notEqual(unreadable.result.status,0);
 assert.deepEqual(unreadable.outputs,{});
 // The same proof as any tag: moved, unreviewed or unchecked publishes nothing, and so does any other Add-on's name.
 for(const files of [{...reviewedTag(),compare:{status:'diverged'}},{...reviewedTag(),ref:{object:{type:'commit',sha:other}}},{...reviewedTag(),'jobs-7':pages({jobs:[{name:'check',conclusion:'failure'}]})}]) {
  const refused=provenance(t,{branch:'plan-board-v0.1.0',files});
  assert.notEqual(refused.result.status,0);
  assert.deepEqual(refused.outputs,{});
 }
 for(const branch of ['other-addon-v0.1.0','plan-board-v0.1','plan-board-0.1.0']) assert.notEqual(provenance(t,{branch}).result.status,0,branch);
 // A gtmworks tag never reads the Add-on's registry.
 assert.doesNotMatch(provenance(t).calls,/plan-board/);
 assert.equal(groupOf({path:'.github/workflows/release-tag.yml',event:'push',head_branch:'plan-board-v0.1.0',head_sha:sha}),'plan-board-v0.1.0');
});

test('the Plan board job builds addons/plan-board for both platforms as ghcr.io/<repo>-plan-board:X.Y.Z, at the version its package says', t => {
 const buildJob=workflow.jobs['plan-board-build'],joinJob=workflow.jobs['plan-board'];
 assert.deepEqual(buildJob.needs,'provenance');
 assert.equal(buildJob.if,"${{ needs.provenance.outputs.addon != '' }}");
 assert.deepEqual(buildJob.permissions,{contents:'read',packages:'write'});
 const builds=buildJob.steps.filter(step=>step.uses?.startsWith('docker/build-push-action@'));
 assert.equal(builds.length,1);
 assert.equal(builds[0].with.context,'addons/plan-board');
 assert.equal(builds[0].with.file,'addons/plan-board/Dockerfile');
 assert.equal(builds[0].with.platforms,'${{ matrix.platform }}');
 assert.equal(builds[0].with.outputs,'type=image,name=${{ env.IMAGE }}-plan-board,push-by-digest=true,name-canonical=true,push=true');
 assert.equal(builds[0].with.tags,undefined);
 assert.deepEqual(joinJob.needs,['provenance','plan-board-build']);
 assert.equal(joinJob.if,"${{ needs.provenance.outputs.addon != '' }}");
 assert.deepEqual(joinJob.permissions,{contents:'read',packages:'write'});
 assert.match(runs('plan-board'),/ref="\$IMAGE-plan-board:\$VERSION"/);
 assert.match(runs('plan-board'),/--annotation "index:org\.opencontainers\.image\.revision=\$SHA"/);
 assert.match(runs('plan-board'),/docker buildx imagetools create[^]*?-t "\$ref"[^]*?"\$IMAGE-plan-board@\$amd64" "\$IMAGE-plan-board@\$arm64"/);
 assert.match(runs('plan-board'),/docker manifest inspect "\$IMAGE-plan-board:\$VERSION"/);
 for(const arch of ['amd64','arm64']) assert.match(runs('plan-board'),new RegExp(arch));
 // The tag names the version the Add-on's own package says, and the catalogue offers that same one (tests/addons.test.mjs).
 const check=buildJob.steps.find(step=>/package\.json/.test(step.run||''));
 assert.ok(buildJob.steps.indexOf(check)<buildJob.steps.indexOf(builds[0]));
 const own=JSON.parse(readFileSync('addons/plan-board/package.json','utf8')).version;
 const at=version=>spawnSync('bash',['-c',`set -eo pipefail\n${check.run}`],{encoding:'utf8',env:{...process.env,VERSION:version}});
 assert.equal(at(own).status,0,at(own).stderr);
 const wrong=at('9.9.9');
 assert.notEqual(wrong.status,0);
 assert.match(wrong.stderr,new RegExp(`::error::plan-board-v9\\.9\\.9 names a commit whose Plan board Add-on is version ${own.replace(/\./g,'\\.')}`));
});

// Runs the pin job's Add-on check with docker and gh replaced: the registry's tag and index, main's compare, and the
// contract.mjs at the pinned image's commit.
function addonPin(t,{digest='sha256:'+'c'.repeat(64),index,compare='ahead',missing=false,private:hidden=false,
 imageContract=readFileSync('addons/plan-board/contract.mjs','utf8'),tag='1.2.3',release='d'.repeat(40),revision=sha,mainDigest=''}={}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-addon-pin-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const output=join(directory,'output');
 writeFileSync(output,'');
 writeFileSync(join(directory,'contract.mjs'),imageContract);
 mkdirSync(join(directory,'bin'));
 // gh is a program, not a shell function: the step calls it, and so does the script the step calls.
 writeFileSync(join(directory,'bin','gh'),`#!/bin/bash
printf '%s\\n' "$*" >> "$STUB/calls"
case "$*" in
 *"/compare/"*) [[ "$2" == */compare/$REVISION...main ]] && echo "$COMPARE";;
 *"/contents/addons/plan-board/contract.mjs?ref=$REVISION"*) base64 -w0 "$STUB/contract.mjs"; echo;;
 *) exit 1;;
esac
`,{mode:0o755});
 const step=workflow.jobs['plan-board-pin'].steps.find(step=>step.id==='plan-board');
 const manifests=index??{manifests:['amd64','arm64'].map(architecture=>({platform:{os:'linux',architecture}})),annotations:{'org.opencontainers.image.revision':revision}};
 writeFileSync(join(directory,'index'),JSON.stringify(manifests));
 // The step runs as GitHub runs a step with no shell, bash -e alone, so it must set pipefail itself.
 const script=`set -e
export PATH="$STUB/bin:$PATH"
docker() {
 printf '%s\\n' "$*" >> "$STUB/calls"
 if [[ "$1 $2" == "manifest inspect" ]]; then [[ $3 == *@$DIGEST ]] && docker_manifest; return; fi
 [[ "$1 $2 $3" == "buildx imagetools inspect" ]] || return 1
 if [[ $4 == --raw ]]; then [[ $5 == *@$DIGEST ]] || return 1; cat "$STUB/index"; return; fi
 [[ -z $MISSING ]] || { echo "ERROR: $4: not found" >&2; return 1; }
 printf '{"digest":"%s"}\\n' "$DIGEST"
}
# The anonymous read: no credentials of the job's login, and a private package refuses it.
docker_manifest() { [[ $DOCKER_CONFIG == "$RUNNER_TEMP/no-account" && -z $PRIVATE ]]; }
${step.run}`;
 const result=spawnSync('bash',['-c',script],{encoding:'utf8',env:{...process.env,STUB:directory,GITHUB_OUTPUT:output,GITHUB_REPOSITORY:repo,
  IMAGE:`ghcr.io/${repository}`,GH_TOKEN:'',DIGEST:digest,REVISION:revision,COMPARE:compare,MISSING:missing?'1':'',PRIVATE:hidden?'1':'',
  RUNNER_TEMP:directory,GITHUB_REPOSITORY_OWNER:repo.split('/')[0],DOCKER_CONFIG:'',TAG:tag,SHA:release,MAIN_DIGEST:mainDigest}});
 const outputs=Object.fromEntries(readFileSync(output,'utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)));
 return {result,outputs,calls:existsSync(join(directory,'calls'))?readFileSync(join(directory,'calls'),'utf8'):''};
}

test('a gtmworks release pins the catalogue\'s Plan board Add-on version by digest, and fails before building when it is not published or its pinned image holds another contract.mjs', t => {
 const version=addonCatalogue.find(addon=>addon.key==='plan-board').version;
 const pin=workflow.jobs['plan-board-pin'],image=workflow.jobs.image;
 // Written in one place: the catalogue (lib/addons.mjs), which the step reads; the workflow names no version of its own.
 assert.doesNotMatch(workflowText,new RegExp(`plan-board:${version.replace(/\./g,'\\.')}`));
 const pinned=addonPin(t);
 assert.equal(pinned.result.status,0,pinned.result.stderr);
 assert.equal(pinned.outputs.image,`ghcr.io/${repository}-plan-board:${version}@sha256:${'c'.repeat(64)}`);
 assert.match(pinned.calls,new RegExp(`imagetools inspect ghcr\\.io/${repository}-plan-board:${version.replace(/\./g,'\\.')} --format`));
 assert.match(pinned.calls,new RegExp(`imagetools inspect --raw ghcr\\.io/${repository}-plan-board@sha256:c{64}`),'every later read is by digest');
 assert.match(pinned.calls,new RegExp(`contents/addons/plan-board/contract\\.mjs\\?ref=${sha}`),'the contract is read at the pinned image\'s commit');
 assert.match(pin.steps.find(step=>step.id==='plan-board').run,/node scripts\/check-plan-board-pair\.mjs "\$version" "\$revision" "\$SHA"/);
 assert.equal(pin.steps.find(step=>step.id==='plan-board').env.SHA,'${{ needs.provenance.outputs.sha }}');
 const refused=(name,options,message)=>{
  const run=addonPin(t,options);
  assert.notEqual(run.result.status,0,name);
  assert.equal(run.outputs.image,undefined,name);
  assert.match(run.result.stderr,message,name);
 };
 refused('unpublished',{missing:true},new RegExp(`::error::this release pins the Plan board Add-on ${version.replace(/\./g,'\\.')} \\(lib/addons\\.mjs\\).*plan-board-v${version.replace(/\./g,'\\.')} publishes it first`));
 refused('one platform',{index:{manifests:[{platform:{os:'linux',architecture:'amd64'}}],annotations:{'org.opencontainers.image.revision':sha}}},/no single linux\/arm64/);
 refused('no commit',{index:{manifests:['amd64','arm64'].map(architecture=>({platform:{os:'linux',architecture}}))}},/records no commit SHA/);
 refused('not on main',{compare:'diverged'},/not on main \(compare: diverged\)/);
 // The pinned image's contract.mjs must be this release's: a changed contract without a new Add-on version would pair a
 // gate with an Add-on that does not know its paths (#1773).
 refused('another contract',{imageContract:'// another release\n'},/::error::the pinned Plan board Add-on [\d.]+ was built from [0-9a-f]{40}, whose addons\/plan-board\/contract\.mjs differs from this release's.*raise the Add-on's version/);
 // Main's image pins it too, and no install has an account: a package still private stops main as it stops a tag.
 refused('private',{private:true},/::error::ghcr\.io\/[\w./-]+-plan-board cannot be read without an account\..*packages\/container\/[\w-]+-plan-board\/settings, Change visibility/);
 // Before anything of the app is built or pushed, and handed to the image and the release files.
 const at=id=>pin.steps.findIndex(step=>step.id===id);
 assert.ok(at('plan-board')>=0&&at('plan-board-main-index')<at('plan-board'));
 assert.ok(pin.steps.findIndex(step=>step.uses?.startsWith('docker/login-action@'))<at('plan-board'),'a private package is read with the job token');
 assert.ok([workflow.jobs['app-build'].needs].flat().includes('plan-board-pin'));
 assert.ok([workflow.jobs['app-build'].needs].flat().includes('sandbox-index'));
 assert.equal(pin.outputs.image,'${{ steps.plan-board.outputs.image }}');
 assert.equal(image.outputs['plan-board-image'],'${{ needs.plan-board-pin.outputs.image }}');
 const install=workflow.jobs['install-test'];
 assert.match(runs('install-test'),/release-assets\.mjs "\$IMAGE:\$TAG@\$DIGEST" release "\$SANDBOX_IMAGE" "\$PLAN_BOARD_IMAGE"/);
 for(const step of install.steps.filter(step=>/PLAN_BOARD_IMAGE/.test(step.run||''))) assert.equal(step.env.PLAN_BOARD_IMAGE,'${{ needs.image.outputs.plan-board-image }}',step.name);
 // The release install pulls the Add-on with no account and starts it at the pinned version, as the updater does.
 assert.match(runs('install-test'),/docker manifest inspect "\$IMAGE-plan-board@\$\{PLAN_BOARD_IMAGE##\*@\}"/);
 assert.match(runs('install-test'),/sh install\.sh addon plan-board/);
 assert.match(workflow.jobs.release.steps.find(step=>/gh release create/.test(step.run||'')).run,/Plan board Add-on image: \$PLAN_BOARD_IMAGE/);
});

// #3410: a main build ships the Plan board Add-on of its own commit. The image job's first step judges whether
// addons/plan-board must be built: it compares the folder's git tree with the one the published main Add-on records.
// Runs the step with docker answering from the stub's files: published (the main Add-on's index), or a registry error.
function mainAddon(t,{published,error}={}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-main-addon-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const output=join(directory,'output');
 writeFileSync(output,'');
 if(published) writeFileSync(join(directory,'published'),JSON.stringify(published));
 const step=workflow.jobs['plan-board-main'].steps.find(step=>step.id==='plan-board-main');
 const script=`set -e
docker() {
 printf '%s\\n' "$*" >> "$STUB/calls"
 [[ "$1 $2 $3" == "buildx imagetools inspect" ]] || return 1
 if [[ -n $ERROR ]]; then echo "$ERROR" >&2; return 1; fi
 if [[ $4 == --raw ]]; then [[ $5 == *@sha256:${'e'.repeat(64)} ]] || return 1; cat "$STUB/published"; return; fi
 [[ $4 == "$IMAGE-plan-board:main" && -f $STUB/published ]] || { echo "ERROR: $4: not found" >&2; return 1; }
 printf '{"digest":"sha256:%s"}\\n' "${'e'.repeat(64)}"
}
${step.run}`;
 const result=spawnSync('bash',['-c',script],{encoding:'utf8',env:{...process.env,STUB:directory,GITHUB_OUTPUT:output,
  IMAGE:`ghcr.io/${repository}`,SHA:sha,RUNNER_TEMP:directory,ERROR:error??''}});
 const outputs=Object.fromEntries(readFileSync(output,'utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)));
 return {result,outputs};
}

test('a main build builds the Plan board Add-on from its own commit, unless the published main Add-on holds the same folder (#3410)', t => {
 const main=workflow.jobs['plan-board-main'],buildJob=workflow.jobs['plan-board-main-build'],pin=workflow.jobs['plan-board-pin'];
 const tree=spawnSync('git',['rev-parse','HEAD:addons/plan-board'],{encoding:'utf8'}).stdout.trim();
 const judge=main.steps.find(step=>step.id==='plan-board-main');
 assert.equal(judge.if,"${{ needs.provenance.outputs.tag == 'main' }}");
 assert.equal(main.if,"${{ needs.provenance.outputs.tag != '' }}");
 // The folder changed since the published main Add-on (or none is published yet): it is built.
 for(const [name,options] of [['changed',{published:{annotations:{'io.gtmworks.plan-board.tree':'f'.repeat(40)}}}],['none yet',{}],
  ['first, as ghcr answers',{error:'ERROR: denied: denied'}],['recorded no tree',{published:{annotations:{}}}]]) {
  const run=mainAddon(t,options);
  assert.equal(run.result.status,0,`${name}: ${run.result.stderr}`);
  assert.deepEqual(run.outputs,{tree,mark:`main ${sha.slice(0,7)}`,build:'true'},name);
 }
 // The same folder: nothing is built, and the published main Add-on is pinned again, by digest.
 const same=mainAddon(t,{published:{annotations:{'io.gtmworks.plan-board.tree':tree}}});
 assert.equal(same.result.status,0,same.result.stderr);
 assert.deepEqual(same.outputs,{tree,mark:`main ${sha.slice(0,7)}`,digest:'sha256:'+'e'.repeat(64)});
 assert.match(same.result.stdout,/::notice::addons\/plan-board is the tree [0-9a-f]{40} the published main Add-on was built from: nothing is built/);
 // A registry that cannot answer stops the run rather than building blind or pinning nothing.
 const unreadable=mainAddon(t,{error:'ERROR: unauthorized'});
 assert.notEqual(unreadable.result.status,0);
 assert.match(unreadable.result.stderr,/::error::the published main Plan board Add-on cannot be read/);
 // Built for both platforms from the folder, under the moving tag main, recording its commit and tree, and marked with the
 // build the install prints after the version; the versioned Add-on's build cache is shared per platform.
 assert.equal(buildJob.if,"${{ needs.provenance.outputs.tag == 'main' && needs.plan-board-main.outputs.build == 'true' }}");
 assert.ok(buildJob.needs.includes('plan-board-main'));
 const build=buildJob.steps.find(step=>step.id==='plan-board-build');
 assert.equal(build.with.context,'addons/plan-board');
 assert.equal(build.with.file,'addons/plan-board/Dockerfile');
 assert.equal(build.with.platforms,'${{ matrix.platform }}');
 assert.equal(build.with.outputs,'type=image,name=${{ env.IMAGE }}-plan-board,push-by-digest=true,name-canonical=true,push=true');
 assert.equal(build.with.tags,undefined);
 assert.equal(build.with['build-args'],'PLAN_BOARD_BUILD=${{ needs.plan-board-main.outputs.mark }}');
 assert.match(readFileSync('addons/plan-board/Dockerfile','utf8'),/ARG PLAN_BOARD_BUILD=\nENV PLAN_BOARD_BUILD=\$PLAN_BOARD_BUILD/);
 assert.equal(build.with['cache-from'],'type=gha,scope=release-plan-board-${{ matrix.arch }}');
 // The join in the pin job records the commit and tree on the index under main, only after both platform digests.
 const join=pin.steps.find(step=>step.id==='plan-board-main-index');
 assert.equal(join.if,"${{ needs.plan-board-main.outputs.build == 'true' }}");
 assert.equal(join.env.TREE,'${{ needs.plan-board-main.outputs.tree }}');
 assert.equal(join.env.SHA,'${{ needs.provenance.outputs.sha }}');
 assert.match(join.run,/ref="\$IMAGE-plan-board:main"/);
 assert.match(join.run,/--annotation "index:org\.opencontainers\.image\.revision=\$SHA"/);
 assert.match(join.run,/--annotation "index:io\.gtmworks\.plan-board\.tree=\$TREE"/);
 assert.match(join.run,/docker buildx imagetools create[^]*?-t "\$ref"[^]*?"\$IMAGE-plan-board@\$amd64" "\$IMAGE-plan-board@\$arm64"/);
 assert.ok(pin.needs.includes('plan-board-main-build'));
 // Then pinned by the check every release's Add-on meets: the digest just built, or the one pinned again.
 assert.equal(pin.steps.find(step=>step.id==='plan-board').env.MAIN_DIGEST,'${{ steps.plan-board-main-index.outputs.digest || needs.plan-board-main.outputs.digest }}');
 assert.ok(main.steps.findIndex(step=>step.uses?.startsWith('docker/login-action@'))<main.steps.indexOf(judge));
 assert.ok(pin.steps.findIndex(step=>step.uses?.startsWith('docker/login-action@'))<pin.steps.indexOf(join));
 assert.ok([workflow.jobs['app-build'].needs].flat().includes('plan-board-pin'));
});

// #4490: a release pins the work sandbox image published for its own source, sandbox/, so an update between two releases
// with the same source leaves every Company's work sandbox running. Runs the step that decides it with docker answering
// from the published image's index, or with a registry error, in a checkout whose sandbox/ is `source`.
function sandboxSource(t,{published,error,source='FROM base\n'}={}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-sandbox-source-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const checkout=join(directory,'checkout'),output=join(directory,'output');
 mkdirSync(join(checkout,'sandbox'),{recursive:true});
 writeFileSync(join(checkout,'sandbox/Dockerfile'),source);
 writeFileSync(join(checkout,'page.tsx'),String(Math.random()));
 for(const args of [['init','-q'],['add','.'],['-c','user.name=t','-c','user.email=t@example.com','commit','-q','--no-gpg-sign','-m','release']]) assert.equal(spawnSync('git',args,{cwd:checkout}).status,0);
 const tree=spawnSync('git',['rev-parse','HEAD:sandbox'],{cwd:checkout,encoding:'utf8'}).stdout.trim();
 writeFileSync(output,'');
 if(published) writeFileSync(join(directory,'published'),JSON.stringify(published(tree)));
 const step=workflow.jobs['sandbox-source'].steps.find(step=>step.id==='sandbox-source');
 const script=`set -e
docker() {
 [[ "$1 $2 $3" == "buildx imagetools inspect" ]] || return 1
 if [[ -n $ERROR ]]; then echo "$ERROR" >&2; return 1; fi
 if [[ $4 == --raw ]]; then [[ $5 == "$IMAGE-sandbox@sha256:${'e'.repeat(64)}" ]] || return 1; cat "$STUB/published"; return; fi
 [[ $4 == "$IMAGE-sandbox:source-$TREE" && -f $STUB/published ]] || { echo "ERROR: $4: not found" >&2; return 1; }
 printf '{"digest":"sha256:%s"}\\n' "${'e'.repeat(64)}"
}
${step.run}`;
 const result=spawnSync('bash',['-c',script],{cwd:checkout,encoding:'utf8',env:{...process.env,STUB:directory,TREE:tree,GITHUB_OUTPUT:output,
  IMAGE:`ghcr.io/${repository}`,SHA:sha,RUNNER_TEMP:directory,ERROR:error??''}});
 return {result,tree,outputs:Object.fromEntries(readFileSync(output,'utf8').split('\n').filter(Boolean).map(line=>line.split(/=(.*)/s).slice(0,2)))};
}

test('two releases with the same work sandbox source pin the same image for both platforms, and a changed source is built (#4490)', t => {
 const both=['amd64','arm64'].map(architecture=>({platform:{os:'linux',architecture}}));
 const recorded=tree=>({annotations:{'io.gtmworks.sandbox.tree':tree},manifests:[...both,{platform:{os:'unknown',architecture:'unknown'}}]});
 // Two commits that differ in their pages alone: nothing is built, and both pin the one index, which holds both platforms.
 const [one,two]=[sandboxSource(t,{published:recorded}),sandboxSource(t,{published:recorded})];
 for(const run of [one,two]) {
  assert.equal(run.result.status,0,run.result.stderr);
  assert.deepEqual(run.outputs,{tree:one.tree,image:`ghcr.io/${repository}-sandbox:source-${one.tree}@sha256:${'e'.repeat(64)}`});
 }
 assert.match(releaseInstaller(sourceInstaller,app,one.outputs.image),new RegExp(`^sandbox_image=ghcr\\.io/${repository}-sandbox:source-${one.tree}@sha256:e{64}$`,'m'));
 // Another source is another tag, which no image is published under yet.
 const changed=sandboxSource(t,{source:'FROM base\nRUN true\n'});
 assert.notEqual(changed.tree,one.tree);
 assert.deepEqual(changed.outputs,{tree:changed.tree,build:'true'});
 // An image that does not itself record this source for both platforms is refused, and built.
 for(const [name,options] of [['none yet, as ghcr answers',{error:'ERROR: denied: denied'}],['records no source',{published:()=>({manifests:both})}],
  ['records no annotation',{published:()=>({annotations:{},manifests:both})}],['records another source',{published:()=>recorded('f'.repeat(40))}],
  ['holds one platform',{published:tree=>({...recorded(tree),manifests:both.slice(0,1)})}],['is one platform\'s own image',{published:tree=>({annotations:{'io.gtmworks.sandbox.tree':tree}})}]]) {
  const run=sandboxSource(t,options);
  assert.equal(run.result.status,0,`${name}: ${run.result.stderr}`);
  assert.deepEqual(run.outputs,{tree:one.tree,build:'true'},name);
 }
 // A registry that cannot answer stops the run rather than building blind.
 const unreadable=sandboxSource(t,{error:'ERROR: unauthorized'});
 assert.notEqual(unreadable.result.status,0);
 assert.match(unreadable.result.stderr,/::error::the published work sandbox image cannot be read/);
});

test('the work sandbox is pinned by its source, never by the build that ran (#4490)', () => {
 const source=workflow.jobs['sandbox-source'],index=workflow.jobs['sandbox-index'];
 // The decision is every release's, main's and a tag's.
 assert.equal(source.if,"${{ needs.provenance.outputs.tag != '' }}");
 assert.equal(source.steps.find(step=>step.id==='sandbox-source').if,undefined);
 assert.equal(workflow.jobs['sandbox-build'].if,"${{ needs.provenance.outputs.tag != '' && needs.sandbox-source.outputs.build == 'true' }}");
 for(const step of index.steps.filter(step=>step.id==='index'||step.uses?.startsWith('actions/download-artifact@'))) assert.equal(step.if,"${{ needs.sandbox-source.outputs.build == 'true' }}");
 // What is built says which source it is, under that source's tag; what is pinned is that or the one published before.
 const join=index.steps.find(step=>step.id==='index');
 assert.equal(join.env.TREE,'${{ needs.sandbox-source.outputs.tree }}');
 assert.match(join.run,/--annotation "index:io\.gtmworks\.sandbox\.tree=\$TREE"/);
 assert.match(join.run,/echo "image=\$ref@\$digest" >> "\$GITHUB_OUTPUT"/);
 assert.equal(index.outputs.image,'${{ steps.index.outputs.image || needs.sandbox-source.outputs.image }}');
 // No release names its sandbox by its own version: that name changes with every release, and with it every sandbox.
 assert.doesNotMatch(workflowText,/-sandbox:(\$TAG|\$\{\{)/);
});

test('a main build pins its own Plan board Add-on by digest, and a changed contract.mjs no longer freezes main (#3410, #2888)', t => {
 const digest='sha256:'+'e'.repeat(64),other='// a contract no tag published\n';
 // Built from this very commit: the pair holds by construction, whatever contract.mjs the last tag published.
 const own=addonPin(t,{tag:'main',release:sha,revision:sha,digest,mainDigest:digest,imageContract:other});
 assert.equal(own.result.status,0,own.result.stderr);
 assert.equal(own.outputs.image,`ghcr.io/${repository}-plan-board:main@${digest}`);
 assert.doesNotMatch(own.calls,/contents\/addons\/plan-board\/contract\.mjs/);
 assert.doesNotMatch(own.calls,/plan-board:\d+\.\d+\.\d+/,'no versioned image is read on main');
 // Pinned again from an older commit with the same folder: its contract.mjs is read there and is the same.
 const reused=addonPin(t,{tag:'main',release:'d'.repeat(40),revision:sha,digest,mainDigest:digest});
 assert.equal(reused.result.status,0,reused.result.stderr);
 assert.match(reused.calls,new RegExp(`contents/addons/plan-board/contract\\.mjs\\?ref=${sha}`));
 // The same checks as a tagged release's: both platforms, a commit on main, readable with no account.
 for(const [name,options,message] of [['no digest',{mainDigest:''},/names no digest/],['not on main',{compare:'diverged'},/not on main/],['private',{private:true},/cannot be read without an account/]]) {
  const run=addonPin(t,{tag:'main',release:sha,revision:sha,digest,mainDigest:digest,...options});
  assert.notEqual(run.result.status,0,name);
  assert.match(run.result.stderr,message,name);
 }
});

// #2895: a main run whose commit raised the pinned Add-on version is refused by the pin check above until the tag
// publishes that version, and nothing ran main again until the next push. The Add-on path now runs the newest refused main
// run again, whole, so its provenance reads the published main image afresh and publishes only a newer commit.
// Runs the step with gh a program answering from numbered files: list-1 is the first read of main's runs, list-2 the next.
function mainAgain(t,{lists,rerun=true}) {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-main-again-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 lists.forEach((list,index)=>writeFileSync(join(directory,`list-${index+1}`),typeof list==='string'?list:JSON.stringify(list)));
 mkdirSync(join(directory,'bin'));
 writeFileSync(join(directory,'bin','gh'),`#!/bin/bash
printf '%s\\n' "$*" >> "$STUB/calls"
[[ $1 == api ]] || exit 1
case "$*" in
 *"-X POST repos/$GITHUB_REPOSITORY/actions/runs/"*/rerun) [[ -n $RERUN ]] || { echo 'gh: HTTP 403' >&2; exit 1; }; echo '{}';;
 "api repos/$GITHUB_REPOSITORY/actions/workflows/release.yml/runs?event=workflow_run&per_page=100")
  read=$(( $(cat "$STUB/reads" 2>/dev/null || echo 0) + 1 )); echo "$read" > "$STUB/reads"
  [[ -f $STUB/list-$read ]] || { echo 'gh: HTTP 502' >&2; exit 1; }
  cat "$STUB/list-$read";;
 *) echo "unexpected gh $*" >&2; exit 1;;
esac
`,{mode:0o755});
 writeFileSync(join(directory,'bin','sleep'),'#!/bin/bash\nprintf "sleep %s\\n" "$*" >> "$STUB/calls"\n',{mode:0o755});
 const step=workflow.jobs['main-again'].steps.find(step=>step.id==='main-again');
 const result=spawnSync('bash',['-c',`set -e\nexport PATH="$STUB/bin:$PATH"\n${step.run}`],{encoding:'utf8',env:{...process.env,STUB:directory,
  GITHUB_REPOSITORY:repo,GH_TOKEN:'',RERUN:rerun?'1':''}});
 return {result,calls:existsSync(join(directory,'calls'))?readFileSync(join(directory,'calls'),'utf8'):''};
}
const releaseRun=(id,changes={})=>({id,run_number:id,head_branch:'main',display_title:'Release main',status:'completed',conclusion:'failure',run_started_at:'2026-01-01T00:00:00Z',...changes});

test('once a plan-board-vX.Y.Z tag publishes its image, the newest refused main release runs again, without a person or another push (#2895)', t => {
 const job=workflow.jobs['main-again'];
 // After the Add-on's image is pushed, and only then: a re-run of a published version builds nothing and runs nothing.
 assert.deepEqual(job.needs,['provenance','plan-board']);
 assert.equal(job.if,"${{ needs.plan-board.result == 'success' }}");
 assert.deepEqual(job.permissions,{actions:'write'});
 // The newest failed main run (number 12) runs again whole, not an older one, not a tag's, not one that passed.
 const list={workflow_runs:[releaseRun(13,{conclusion:'success'}),releaseRun(14,{display_title:'Release plan-board-v0.3.0'}),releaseRun(19,{display_title:'Release for another CI run'}),releaseRun(12),releaseRun(11),releaseRun(15,{conclusion:'skipped'})]};
 const again=mainAgain(t,{lists:[list]});
 assert.equal(again.result.status,0,again.result.stderr);
 assert.match(again.calls,new RegExp(`api -X POST repos/${repo}/actions/runs/12/rerun\\n`),'the whole run, so provenance compares with the published main image again');
 assert.doesNotMatch(again.calls,/runs\/(11|13|14|15|19)\/rerun|rerun-failed-jobs/);
 assert.match(again.result.stdout,/main Release run 12 runs again/);
 // A main run still in progress may have read the pin before the image was published: it is waited for, then judged.
 const busy={workflow_runs:[releaseRun(16,{status:'in_progress',conclusion:null}),releaseRun(12)]};
 const waited=mainAgain(t,{lists:[busy,{workflow_runs:[releaseRun(16),releaseRun(12)]}]});
 assert.equal(waited.result.status,0,waited.result.stderr);
 assert.match(waited.calls,/sleep \d+\n[^]*runs\/16\/rerun\n/);
 // A main run that started after the image was published is not waited for: it found the image.
 const after=mainAgain(t,{lists:[{workflow_runs:[releaseRun(17,{status:'in_progress',conclusion:null,run_started_at:'2999-01-01T00:00:00Z'}),releaseRun(12)]}]});
 assert.equal(after.result.status,0,after.result.stderr);
 assert.doesNotMatch(after.calls,/sleep/);
 // A newer main run still queued or pending finds the image itself; re-running the older one would replace it in main's
 // concurrency group and publish the older commit, so nothing runs again.
 for(const status of ['queued','pending','waiting']) {
  const pending=mainAgain(t,{lists:[{workflow_runs:[releaseRun(18,{status,conclusion:null}),releaseRun(12)]}]});
  assert.equal(pending.result.status,0,pending.result.stderr);
  assert.doesNotMatch(pending.calls,/rerun/,status);
  assert.match(pending.result.stdout,/::notice::main Release run 18, newer than the refused run 12/,status);
 }
 // A pull request's or a tag's run still going, every one of which reads main as its branch, is neither waited for nor
 // taken for a newer main run.
 const others=mainAgain(t,{lists:[{workflow_runs:[releaseRun(20,{display_title:'Release for another CI run',status:'in_progress',conclusion:null}),
  releaseRun(21,{display_title:'Release plan-board-v0.3.0',status:'in_progress',conclusion:null}),releaseRun(12)]}]});
 assert.equal(others.result.status,0,others.result.stderr);
 assert.doesNotMatch(others.calls,/sleep/);
 assert.match(others.calls,/runs\/12\/rerun\n/);
 // Nothing was refused: nothing runs again, and the step passes.
 const quiet=mainAgain(t,{lists:[{workflow_runs:[releaseRun(13,{conclusion:'success'})]}]});
 assert.equal(quiet.result.status,0,quiet.result.stderr);
 assert.doesNotMatch(quiet.calls,/rerun/);
 assert.match(quiet.result.stdout,/::notice::/);
 // A list that cannot be read, or a re-run GitHub refuses, fails the job rather than passing blind.
 const unreadable=mainAgain(t,{lists:[]});
 assert.notEqual(unreadable.result.status,0);
 assert.match(unreadable.result.stderr,/::error::the main Release runs cannot be read/);
 const refused=mainAgain(t,{lists:[list],rerun:false});
 assert.notEqual(refused.result.status,0);
 assert.match(refused.result.stderr,/::error::main Release run 12 cannot run again/);
 // The pin check and the pair gate are what the run meets again, unchanged.
 assert.match(runs('plan-board-pin'),/node scripts\/check-plan-board-pair\.mjs "\$version" "\$revision" "\$SHA"/);
 assert.match(runs('plan-board-pin'),/and \$ref cannot be read: its tag plan-board-v\$version publishes it first/);
});

// GitHub reports main as the branch of every Release run (a workflow_run run carries the default branch), so main-again
// tells main's runs by their title (#2895): only a push to main whose CI passed is "Release main".
const titleOf=run=>new Function('github',`return 'Release ' + (${workflow['run-name'].replace(/^Release \$\{\{|\}\}$/g,'').trim()});`)({event:{workflow_run:run}});
test('only a release of a push to main whose CI passed is titled "Release main"; a tag\'s is titled after its tag (#2895)', () => {
 const ci={path:'.github/workflows/ci.yml',event:'push',head_branch:'main',head_sha:sha,conclusion:'success'};
 assert.equal(titleOf(ci),'Release main');
 for(const run of [{...ci,conclusion:'failure'},{...ci,event:'pull_request'},{...ci,event:'pull_request',head_branch:'fix/one'},{...ci,event:'merge_group',head_branch:'gh-readonly-queue/main/pr-1'},{...ci,event:'workflow_dispatch'}])
  assert.equal(titleOf(run),'Release for another CI run',JSON.stringify(run));
 assert.equal(titleOf({path:'.github/workflows/release-tag.yml',event:'push',head_branch:'plan-board-v0.3.0',head_sha:sha,conclusion:'success'}),'Release plan-board-v0.3.0');
 assert.equal(titleOf({path:'.github/workflows/release-tag.yml',event:'push',head_branch:'v1.2.3',head_sha:sha,conclusion:'success'}),'Release v1.2.3');
 assert.match(runs('main-again'),/\.display_title == "Release main"/);
 assert.doesNotMatch(runs('main-again'),/head_branch/);
});
