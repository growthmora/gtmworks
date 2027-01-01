import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync, statSync, existsSync, symlinkSync, linkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { load } from 'js-yaml';
import { generateInstallEnv } from '../lib/install-env.mjs';
import { archiveReadHere } from './archive-read.mjs';
import { alpineImage, copyRepository, withoutFilesRevision, fromOwnRelease } from './install-files.mjs';

// The backup's round trip and the archives of earlier installs, by scripts/install.sh with Docker replaced. The rest of the
// installer is in install.test.mjs and install-restore.test.mjs, beside this one, so they run side by side.

const plainNames=[['How to link to your shop.md','a guide'],['Lead -> Sale.png','a picture'],['to be continued../part 2.md','a chapter'],['łódź -> dvořák.md','a list']];

// Every Company's Engine is in one archive (#386): each Engine's data volume, under the Engine's own folder name, and
// its key folder. A restore puts each Engine's data back into its own volume, starts every Engine and joins the app and
// the worker to each Engine's network; a failed extraction stays offline.
test('backup and restore round-trip every Engine\'s volume and key; failed extraction stays offline', t => {
 const compose=load(readFileSync('docker-compose.install.yml','utf8'));
 const engine=load(readFileSync('scripts/engine-template.yml','utf8'));
 const paths=['var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage'];
 // The Agents' profiles, rules, knowledge, skills, memory and history live only in their own Company's Engine volume
 // (#349, ADR 0018), one volume per Engine.
 const firstVolume='gtmworks-install_hermes', secondVolume='gtmworks-engine-second-company';
 assert.ok(compose.services.db.volumes.includes(`database:/${paths[0]}`));
 assert.ok(compose.services.db.volumes.includes(`database-config:/${paths[1]}`));
 assert.ok(compose.services.storage.volumes.includes(`files:/${paths[2]}`));
 assert.equal(compose.services.storage.environment.FILE_STORAGE_BACKEND_PATH,`/${paths[2]}`);
 assert.ok(engine.services.engine.volumes.includes('data:/opt/data'));
 assert.equal(engine.volumes.data.name,'${ENGINE_VOLUME:?Run scripts/install.sh}');
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-roundtrip-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin','.engines/first','.engines/second-company',
  ...paths.map(path=>`volumes/${path}`),`volumes/${firstVolume}/agents`,`volumes/${secondVolume}/profiles/co-second/memories`,
  'volumes/gtmworks-folder-first/co-first/.cache','volumes/gtmworks-folder-second-company/ag-second/site/node_modules/pkg']) {
  mkdirSync(join(directory,folder),{recursive:true});
 }
 // Each Company's work disk, as an install of this release has one (#507): the backup mounts it, never makes one.
 for(const folder of ['first','second-company']) { mkdirSync(join(directory,'.work-disks',folder,'fs'),{recursive:true}); writeFileSync(join(directory,'.work-disks',folder,'fs.img'),''); }
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 copyFileSync('scripts/engine-template.yml',join(directory,'scripts/engine-template.yml'));
 const secrets=Object.entries(generateInstallEnv()).map(([name,value])=>`${name}=${value}`).join('\n');
 writeFileSync(join(directory,'.env.install'),secrets,{mode:0o600});
 // The image every Company's sandbox runs, as an install of this release records it (#392): the Engines restart with
 // their sandboxes after a backup.
 writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 // Each Engine's key lives in its own file, and travels in the archive (#385).
 const engineEnv=(name,volume,network,key)=>
  `ENGINE_NAME=${name}\nENGINE_KEY=${key}\nENGINE_VOLUME=${volume}\nENGINE_NETWORK=${network}\nENGINE_PLUGIN_REVISION=\n`;
 const firstEnv=engineEnv('gtmworks-engine-first',firstVolume,'gtmworks-engine-first','a1'.repeat(32));
 const secondEnv=engineEnv('gtmworks-engine-second-company',secondVolume,'gtmworks-engine-second-company','b2'.repeat(32));
 writeFileSync(join(directory,'.engines/first/.env'),firstEnv,{mode:0o600});
 writeFileSync(join(directory,'.engines/second-company/.env'),secondEnv,{mode:0o600});
 for(const path of paths) writeFileSync(join(directory,'volumes',path,'saved'),'original',{mode:0o640});
 writeFileSync(join(directory,'volumes',firstVolume,'agents','SOUL.md'),'the team says this',{mode:0o600});
 writeFileSync(join(directory,'volumes',secondVolume,'profiles','co-second','memories','MEMORY.md'),'the second team says this',{mode:0o600});
 // Only a folder is left out as what an Engine rebuilds: a file of the same name at its volume's root is kept (#1803).
 writeFileSync(join(directory,'volumes',secondVolume,'installs'),'a file, not the folder',{mode:0o600});
 // What an Engine rebuilds by itself (#1803, ADR 0048): its uv cache, with a relative link inside it, the dependency
 // environment its own install committed, with an absolute link into the Engine's image and a file hard-linked from the
 // cache as uv links it, and an isolated tool environment. None of it is archived.
 for(const folder of ['cache/uv/archive-v0/abc/pkg','cache/uv/wheels','installs/0123456789abcdef/environments/gen1/venv/bin',
  'installs/0123456789abcdef/environments/gen1/venv/lib/pkg','environments/tool/venv/bin']) mkdirSync(join(directory,'volumes',firstVolume,folder),{recursive:true});
 writeFileSync(join(directory,'volumes',firstVolume,'cache/uv/archive-v0/abc/pkg/__init__.py'),'cached');
 symlinkSync('../archive-v0/abc',join(directory,'volumes',firstVolume,'cache/uv/wheels/pkg'));
 writeFileSync(join(directory,'volumes',firstVolume,'installs/0123456789abcdef/facts.json'),'{}');
 symlinkSync('/opt/hermes/tools/python-3.14.9/bin/python3',join(directory,'volumes',firstVolume,'installs/0123456789abcdef/environments/gen1/venv/bin/python'));
 linkSync(join(directory,'volumes',firstVolume,'cache/uv/archive-v0/abc/pkg/__init__.py'),join(directory,'volumes',firstVolume,'installs/0123456789abcdef/environments/gen1/venv/lib/pkg/__init__.py'));
 symlinkSync('/opt/hermes/tools/python-3.14.9/bin/python3',join(directory,'volumes',firstVolume,'environments/tool/venv/bin/python'));
 // Links anywhere else in an Engine's volume are left out as a work folder's are: one inside it, one that climbs out of
 // it and one to an absolute path; a file with two names keeps its first.
 symlinkSync('SOUL.md',join(directory,'volumes',firstVolume,'agents/latest.md'));
 // A running Engine's sockets (#3079): left as files by a process that did not close them, as an Engine's gateway.sock is
 // while it runs. tar copies none, so the archive names none, or its compression would look for one it never copied.
 for(const socket of ['gateway.sock','agents/loop.sock']) {
  const made=spawnSync(process.execPath,['-e',`require('net').createServer().listen(${JSON.stringify(join(directory,'volumes',firstVolume,socket))},()=>process.exit(0))`]);
  assert.equal(made.status,0,String(made.stderr));
 }
 symlinkSync('../../../etc',join(directory,'volumes',firstVolume,'agents/climbs'));
 symlinkSync('/etc/passwd',join(directory,'volumes',firstVolume,'agents/absolute'));
 linkSync(join(directory,'volumes',firstVolume,'agents','SOUL.md'),join(directory,'volumes',firstVolume,'agents','SOUL.md.copy'));
 // A link whose name tar would read as a pattern is left out by its own name only: its siblings stay.
 symlinkSync('SOUL.md',join(directory,'volumes',firstVolume,'agents/a*'));
 symlinkSync('SOUL.md',join(directory,'volumes',firstVolume,'agents/x[1]'));
 writeFileSync(join(directory,'volumes',firstVolume,'agents/ab'),'kept');
 writeFileSync(join(directory,'volumes',firstVolume,'agents/x1'),'kept');
 // Each Company's work folder (#399), with a file its Agent made and the tool caches its commands left.
 writeFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/brief.md'),'the first brief',{mode:0o644});
 // Names a listing also uses to show a link, or a folder above, are names like any other: the check once refused the whole
 // backup for one, so no backup of such an install was ever kept.
 for(const [name,text] of plainNames) { mkdirSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second',name,'..'),{recursive:true}); writeFileSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second',name),text); }
 // The links an Agent can make in it: a restore refuses a link member, so the backup leaves out the one that points to the
 // file, and holds the file with two names under both.
 symlinkSync('brief.md',join(directory,'volumes/gtmworks-folder-first/co-first/latest.md'));
 linkSync(join(directory,'volumes/gtmworks-folder-first/co-first/brief.md'),join(directory,'volumes/gtmworks-folder-first/co-first/brief-again.md'));
 writeFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/.cache/big.bin'),'cache');
 // A file a tool also linked into its cache keeps its own name: the cache's name sorts first and is left out with the cache.
 writeFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/report.md'),'the report',{mode:0o644});
 linkSync(join(directory,'volumes/gtmworks-folder-first/co-first/report.md'),join(directory,'volumes/gtmworks-folder-first/co-first/.cache/report.md'));
 writeFileSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second/site/index.html'),'the second site',{mode:0o644});
 // A work folder's own copy of a path that ends as an Engine's left-out folder does is kept: only the path from the
 // archive's root counts (#1803).
 mkdirSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second/fixtures/engines/first/cache'),{recursive:true});
 writeFileSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second/fixtures/engines/first/cache/kept.md'),'kept');
 writeFileSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second/site/node_modules/pkg/index.js'),'module');
 writeFileSync(join(directory,'bin/docker'),`#!/usr/bin/env node
import assert from 'node:assert/strict';
import { appendFileSync, copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const args=process.argv.slice(2),cwd=process.cwd(),root=cwd+'/volumes';
appendFileSync(cwd+'/commands',JSON.stringify(args)+'\\n');
${archiveReadHere}
if(args.includes('{{.State.Health.Status}}')) { console.log('healthy'); process.exit(0); }
// The containers a backup holds (#3079): docker pause and unpause, kept in ./paused, one a line.
const paused=()=>existsSync(cwd+'/paused')?readFileSync(cwd+'/paused','utf8').split('\\n').filter(Boolean):[];
if(args[0]==='pause') { writeFileSync(cwd+'/paused',[...paused(),args[1]].join('\\n')+'\\n'); if(typeof process.env.AT_PAUSE==='string'&&paused().length===1) spawnSync('sh',['-c',process.env.AT_PAUSE],{cwd:root,stdio:'inherit'}); process.exit(0); }
if(args[0]==='unpause') { writeFileSync(cwd+'/paused',paused().filter(id=>id!==args[1]).join('\\n')+'\\n'); process.exit(0); }
if(args[0]==='inspect'&&String(args[2]).includes('.State.Paused')) {
 const held=paused().includes(args.at(-1))?'true':'false';
 console.log(String(args[2]).includes('.State.Running')?\`true \${held} healthy\`:held); process.exit(0);
}
// Each running Engine and sandbox, named as Docker lists it.
if(args[0]==='ps'&&args.includes('status=running')) { console.log(args[args.indexOf('--filter')+1].replace(/^name=\\^/,'').replace(/\\$$/,'')); process.exit(0); }
// The staging volume the backup copies into before it compresses (#3079).
if(args[0]==='volume'&&args[1]==='rm') { rmSync(root+'/staging',{recursive:true,force:true}); process.exit(0); }
if(args[0]==='volume'&&args[1]==='create') { mkdirSync(root+'/staging',{recursive:true}); process.exit(0); }
if(args.some(arg=>String(arg).includes('/data/ssh/id_ed25519'))) { console.log('client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost'); process.exit(0); }
// Each named volume mounted at /engines/<folder> or /work/<folder> is the folder of that name in ./volumes (Docker would
// mount it there); the volume's own folder is a link to it, so a mount is a real directory to tar.
mkdirSync(root+'/engines',{recursive:true});
mkdirSync(root+'/work',{recursive:true});
for(let index=0;index<args.length;index++) {
 if(args[index]!=='-v') continue;
 const [source,target]=args[index+1].split(':');
 if(!target||!/^\\/(engines|work)\\//.test(target)) continue;
 const from=root+'/'+source,to=root+target;
 if(existsSync(from)&&lstatSync(from).isSymbolicLink()) continue;
 rmSync(to,{recursive:true,force:true});
 if(existsSync(from)) renameSync(from,to); else mkdirSync(to,{recursive:true});
 symlinkSync(to,from);
}
// Nothing Docker is restarting: the backup holds what runs (#3079).
if(args.includes('ps')&&(args.includes('restarting')||args.includes('status=restarting'))) process.exit(0);
if(args[0]==='compose') {
 if(args.includes('stop')) writeFileSync(cwd+'/stopped','yes');
 if(args.includes('up')) writeFileSync(cwd+'/stopped','no');
 if(args.includes('ps')) {
  if(!args.includes('-aq')) console.log(args.at(-1)+'-id');
  else console.log(args.at(-1)+'-'+(existsSync(cwd+'/stopped')&&readFileSync(cwd+'/stopped','utf8')==='yes'?'stopped':'id'));
 }
 if(args.includes('psql')) {
  const sql=args.join(' ');
  if(sql.includes('agents shape')) console.log('new');
  else if(sql.includes('moved main agents')) console.log('0');
  else if(sql.includes('moved main companies')) console.log('');
  else if(sql.includes('new profile agents')) console.log('0');
  else console.log(args.some(argument=>String(argument).includes('from public.company_engines'))
   ?'http://gtmworks-engine-first:8642\\nhttp://gtmworks-engine-second-company:8642':'t');
 }
} else if(args.includes('${alpineImage}')) {
 const command=args.slice(args.indexOf('${alpineImage}')+1);
 // The variables a helper is given with -e, as Docker gives them to its process.
 const variables={};
 for(let index=0;index<args.indexOf('${alpineImage}');index++) if(args[index]==='-e') { const [name,...value]=args[index+1].split('='); variables[name]=value.join('='); }
 const pass=variables.BACKUP_PASS;
 if(args.includes('--volumes-from')&&pass) {
  // Each copy reads the volumes of the running services: the live one while they serve, the held one while every
  // container that writes them is paused, the database first (#3079).
  assert.match(args[args.indexOf('--volumes-from')+1],/^db-/);
  assert.ok(args.some(arg=>/^storage-/.test(arg)),'the files volume is archived too');
  if(pass==='held') assert.deepEqual(paused(),['db-id','storage-id','gtmworks-engine-first','gtmworks-sandbox-first','gtmworks-engine-second-company','gtmworks-sandbox-second-company']);
  else assert.deepEqual(paused(),[],'the live copy holds nothing');
 }
 const backingUp=command[0]==='sh'&&Boolean(pass);
 if(backingUp) {
  // tar gets every entry by its own path and no pattern, which BusyBox would match against the end of every path (#1803).
  assert.ok(command[2].includes('tar -cf - --no-recursion -T'));
  assert.ok(!command[2].includes(' -X '));
  assert.ok(args.includes('gtmworks-folder-first:/work/first:ro'),'the first work folder is archived');
  assert.ok(args.includes('gtmworks-folder-second-company:/work/second-company:ro'),'the second work folder is archived');
  assert.ok(args.includes(cwd+'/.env.install:/.env.install:ro'));
  assert.ok(args.includes(cwd+'/.engines:/.engines:ro'),'the Engine keys are archived too');
  assert.ok(args.includes(cwd+'/.install-lock/engines.list:/engines.list:ro'),'the Engines the Companies name are archived too');
  assert.ok(args.includes('gtmworks-install_hermes:/engines/first:ro'),'the first Engine volume is archived');
  assert.ok(args.includes('gtmworks-engine-second-company:/engines/second-company:ro'),'the second Engine volume is archived');
  copyFileSync(cwd+'/.env.install',root+'/.env.install');
  cpSync(cwd+'/.engines',root+'/.engines',{recursive:true});
  copyFileSync(cwd+'/.install-lock/engines.list',root+'/engines.list');
 }
 // The Engines' key files come back into the install folder, not into a volume.
 if(command[0]==='tar' && command[1]==='-xzpf' && command.includes('.engines')) {
  const child=spawnSync(command[0],[...command.slice(1,command.indexOf('-C')).map(arg=>arg.replaceAll('/backup/',cwd+'/.install-lock/')),'-C',cwd,'.engines'],{stdio:'inherit'});
  process.exit(child.status ?? 1);
 }
 if(command[0]==='sh' && !backingUp && !String(command[2]).includes('tar -czf')) {
  assert.ok(command[2].includes('--numeric-owner'));
  assert.ok(command[2].includes('-xzpf'));
  if(process.env.FAIL_EXTRACTION==='1') process.exit(9);
 }
 // The compressing helper reads the staging volume alone.
 if(command[0]==='sh'&&String(command[2]).includes('tar -czf')&&!variables.SINCE) assert.ok(args.includes('gtmworks-install-backup:/staging'),'the archive is compressed from the staging volume');
 mkdirSync(root+'/tmp',{recursive:true});
 const mapped=command.map(arg=>arg==='/' ? root : arg
  .replaceAll('/tmp/',root+'/tmp/')
  .replaceAll('/backup/',cwd+'/.install-lock/')
  .replaceAll('/staging',root+'/staging')
  .replaceAll('/var/lib/',root+'/var/lib/')
  .replaceAll('/etc/postgresql-custom',root+'/etc/postgresql-custom')
  .replaceAll('/opt/data',root+'/opt/data')
  .replaceAll('/engines',root+'/engines')
  .replaceAll('/work',root+'/work')
  .replaceAll('-C / ','-C '+root+' ')
  .replaceAll('cd /\\n','cd '+root+'\\n'));
 // BusyBox's sh sets pipefail; the host's sh may be dash, which does not, so the helpers run in bash here.
 // What the updater saves before it puts a kept backup back (#4451): SAVE_FULL is a disk that fills while it writes.
 if(variables.SINCE) {
  assert.equal(readFileSync(cwd+'/stopped','utf8'),'yes','every writer is stopped before the files are read');
  if(process.env.SAVE_FULL==='1') { console.log('half an archive'); process.exit(1); }
 }
 const child=spawnSync(mapped[0]==='sh'?'bash':mapped[0],mapped.slice(1),{stdio:'inherit',env:{...process.env,...variables}});
 process.exit(child.status ?? 1);
}
`,{mode:0o755});
 // A file that goes away while a copy walks the install (a database temporary file, an Engine journal): find reads its
 // folder, then cannot read it, and fails. VANISH names the copy that meets one.
 const realFind=spawnSync('sh',['-c','command -v find'],{encoding:'utf8'}).stdout.trim();
 writeFileSync(join(directory,'bin/find'),`#!/bin/sh
"${realFind}" "$@"; status=$?
if [ -n "\${BACKUP_PASS:-}" ] && [ "\${VANISH:-}" = "$BACKUP_PASS" ]; then echo "find: gone.tmp: No such file or directory" >&2; exit 1; fi
exit $status
`,{mode:0o755});
 const env={...process.env,PATH:`${directory}/bin:${process.env.PATH}`};
 const run=(...args)=>spawnSync('sh',['scripts/install.sh',...args],{cwd:directory,env,encoding:'utf8'});
 // Writes at the boundary (#3079): what an Agent and the database change between the live copy and the hold, made the
 // moment the first container is paused. The held copy must take each as it is then, and the archive with it.
 writeFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/gone.md'),'removed before the hold');
 writeFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/folder-later'),'a file that becomes a folder');
 const boundary=[
  'printf "changed at the boundary" > work/first/co-first/brief.md',
  'rm work/first/co-first/gone.md',
  'printf "made at the boundary" > work/second-company/ag-second/site/new.html',
  'rm work/first/co-first/folder-later && mkdir work/first/co-first/folder-later && printf inside > work/first/co-first/folder-later/note.md',
  'printf "row written at the boundary" > var/lib/postgresql/data/saved',
  'printf "a running database names its process" > var/lib/postgresql/data/postmaster.pid'].join(' && ');
 // The held copy copies again only what changed since the live copy began: what changed more than a second before it,
 // as everything written above is by now, is taken from the live copy.
 spawnSync('sleep',['2']);
 // The live copy meets files that go away as it walks, and goes on: the held copy walks everything again.
 const backup=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,env:{...env,AT_PAUSE:boundary,VANISH:'live'},encoding:'utf8'});
 assert.equal(backup.status,0,backup.stderr);
 const [,again,total]=backup.stdout.match(/^The held copy copied ([0-9]+) of ([0-9]+) entries again\.$/m)??[];
 assert.ok(Number(again)>0&&Number(again)<Number(total),backup.stdout);
 assert.match(backup.stdout,/^The backup held the install for [0-9]+ seconds, and everything it held was ready again [0-9]+ seconds after it began\. The archive is compressed while gtmworks serves\.$/m);
 assert.match(backup.stdout,/^The check of the backup took [0-9]+ seconds and read its [1-9][0-9]* MB once\.$/m);
 assert.match(backup.stdout,/^The backup passed its check\.$/m);
 const archive=join('backups',readdirSync(join(directory,'backups'))[0]);
 assert.equal(statSync(join(directory,archive)).mode & 0o777,0o600);
 // Nothing that serves stopped (#3079): the live copy ran while everything ran, then the database, the stored files and
 // every Engine with its work sandbox (#399) were paused, the database first, for the held copy alone, and ran again
 // before the archive was compressed.
 const ran=readFileSync(join(directory,'commands'),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
 const at=test=>ran.findIndex(test);
 const live=at(command=>command.includes('BACKUP_PASS=live')),held=at(command=>command.includes('BACKUP_PASS=held'));
 const compressed=at(command=>String(command.at(-1)).includes('tar -czf'));
 const holds=['db-id','storage-id','gtmworks-engine-first','gtmworks-sandbox-first','gtmworks-engine-second-company','gtmworks-sandbox-second-company'];
 const pauses=holds.map(id=>at(command=>command.join(' ')===`pause ${id}`)),unpauses=holds.map(id=>at(command=>command.join(' ')===`unpause ${id}`));
 assert.ok(live>=0&&held>live&&compressed>held,JSON.stringify(ran));
 assert.deepEqual([...pauses].sort((a,b)=>a-b),pauses,'held in order, the database first');
 assert.ok(pauses[0]>live&&pauses.at(-1)<held,'every writer is held for the held copy, and only then');
 for(const index of unpauses) assert.ok(index>held&&index<compressed,'each runs again before the archive is compressed');
 assert.ok(!ran.some(command=>command.includes('stop')||command.includes('up')||command[0]==='start'),'nothing stops or starts');
 assert.equal(existsSync(join(directory,'paused'))?readFileSync(join(directory,'paused'),'utf8').trim():'','','nothing stays paused');
 assert.equal(existsSync(join(directory,'.install-paused')),false);
 assert.equal(existsSync(join(directory,'volumes/staging')),false,'the staging volume is removed');
 // A walk of the held install must be whole: one that fails stops the backup, lets everything run again and archives
 // nothing, so no archive leaves out what it could not read.
 const unread=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,env:{...env,VANISH:'held'},encoding:'utf8'});
 assert.notEqual(unread.status,0);
 assert.match(unread.stderr,/^find: gone\.tmp: No such file or directory$/m);
 assert.match(unread.stderr,/could not copy the held install \(the lines above say why/);
 assert.deepEqual(readdirSync(join(directory,'backups')),[archive.slice('backups/'.length)],'no second archive');
 assert.equal(existsSync(join(directory,'paused'))?readFileSync(join(directory,'paused'),'utf8').trim():'','','nothing stays paused after a failed walk');
 assert.equal(existsSync(join(directory,'volumes/staging')),false,'the staging volume is removed after a failed walk');
 // The copy is as large as the data. One the disk has no room for, with what gtmworks goes on writing, is refused before
 // anything is copied or held, and never fills the disk the database is on.
 const pausesBefore=readFileSync(join(directory,'commands'),'utf8').split('"pause"').length;
 const noRoom=spawnSync('sh',['scripts/install.sh','backup'],{cwd:directory,env:{...env,GTMWORKS_BACKUP_SPARE:'999999999'},encoding:'utf8'});
 assert.notEqual(noRoom.status,0);
 assert.match(noRoom.stderr,/^Not enough free space in the folder Docker keeps its data in for the backup: its copy takes about [1-9][0-9]* MB, and [0-9]+ MB are free there, of which 999999999 MB stay for gtmworks itself\. Free space, then run this again\.$/m);
 assert.match(noRoom.stderr,/so nothing was archived and nothing was held\.$/m);
 assert.equal(readFileSync(join(directory,'commands'),'utf8').split('"pause"').length,pausesBefore,'nothing is held');
 assert.deepEqual(readdirSync(join(directory,'backups')),[archive.slice('backups/'.length)]);
 assert.equal(existsSync(join(directory,'volumes/staging')),false,'the staging volume is removed');
 // Both Engine volumes are in the archive, each under its own folder, their files under their own names and modes.
 const listed=spawnSync('tar',['-tzf',join(directory,archive)],{encoding:'utf8'});
 assert.equal(listed.status,0,listed.stderr);
 const entries=listed.stdout.trimEnd().split('\n');
 for(const entry of ['engines/first/','engines/first/agents/','engines/first/agents/SOUL.md',
  'engines/second-company/','engines/second-company/profiles/co-second/memories/MEMORY.md']) {
  assert.ok(entries.includes(entry),entry);
 }
 assert.ok(entries.includes('var/lib/storage/'));
 // Every Company's work folder is in the archive under its Engine folder's name, without its tool caches (#399).
 assert.ok(entries.includes('work/second-company/ag-second/site/index.html'));
 assert.ok(!entries.some(entry=>/\/(\.cache|node_modules)\//.test(entry)),'the archive holds no tool cache');
 assert.ok(!entries.includes('work/first/co-first/latest.md'),'the archive holds no symbolic link of a work folder');
 assert.ok(entries.includes('work/first/co-first/report.md'),'a file also linked into a cache keeps its name outside it');
 assert.ok(!entries.some(entry=>entry==='opt/data/'||entry.startsWith('opt/data/')),'the new layout holds no opt/data');
 // No Engine's rebuildable content and no link member at all: a restore refuses one, and never follows one (#1803).
 assert.ok(!entries.some(entry=>/^engines\/[^/]+\/(cache|installs|environments)\//.test(entry)),'the archive holds nothing an Engine rebuilds');
 assert.ok(entries.includes('work/second-company/ag-second/fixtures/engines/first/cache/kept.md'),'a nested path that ends like a left-out folder is kept');
 for(const name of ['ab','x1','SOUL.md.copy']) assert.ok(entries.includes(`engines/first/agents/${name}`),`the archive keeps engines/first/agents/${name}`);
 for(const name of ['latest.md','climbs','absolute','a*','x[1]']) assert.ok(!entries.includes(`engines/first/agents/${name}`),`the archive leaves out engines/first/agents/${name}`);
 for(const socket of ['engines/first/gateway.sock','engines/first/agents/loop.sock']) assert.ok(!entries.includes(socket),`the archive names no socket: ${socket}`);
 const members=spawnSync('tar',['-tvzf',join(directory,archive)],{encoding:'utf8'});
 assert.equal(members.status,0,members.stderr);
 assert.deepEqual(members.stdout.split('\n').filter(line=>/^[lh]/.test(line)),[],'the archive holds no link member');
 for(const [name,text] of plainNames) assert.equal(spawnSync('tar',['-xzOf',join(directory,archive),`work/second-company/ag-second/${name}`],{encoding:'utf8'}).stdout,text,`the archive holds ${name}`);
 // The archive names the Engines its Companies name, so a restore knows every one it must hold (#378, C4).
 assert.ok(entries.includes('engines.list'),'the archive holds the Engines manifest');
 const manifest=spawnSync('tar',['-xzOf',join(directory,archive),'engines.list'],{encoding:'utf8'});
 assert.equal(manifest.status,0,manifest.stderr);
 assert.equal(manifest.stdout,'first\nsecond-company\n');
 // The archive holds the install as it was at the hold: what changed, appeared or changed kind at the boundary as it
 // was then, nothing removed before it, and no postmaster.pid, which would name a process a restored database is not.
 const read=entry=>spawnSync('tar',['-xzOf',join(directory,archive),entry],{encoding:'utf8'}).stdout;
 for(const name of ['brief.md','brief-again.md']) assert.equal(read(`work/first/co-first/${name}`),'changed at the boundary',`a file with two names is held under both: ${name}`);
 assert.equal(read('work/second-company/ag-second/site/new.html'),'made at the boundary');
 assert.equal(read('work/first/co-first/folder-later/note.md'),'inside');
 assert.equal(read('var/lib/postgresql/data/saved'),'row written at the boundary');
 assert.ok(!entries.includes('work/first/co-first/gone.md'),'a file removed before the hold is not archived');
 assert.ok(!entries.includes('var/lib/postgresql/data/postmaster.pid'),'the database\'s postmaster.pid is not archived');
 // What was written since that backup is saved before the updater puts it back (#4451): what a person and the Agents
 // wrote in Storage, an Engine's volume and a work folder, each whole, with every file of a database one of whose files
 // changed, and without what a backup leaves out or what nobody touched.
 const volume=path=>join(directory,'volumes',path);
 for(const [file,text] of [['notes.db','the database'],['notes.db-shm','index'],['still.db','untouched']]) writeFileSync(join(volume(firstVolume),'agents',file),text);
 spawnSync('sleep',['1.1']);
 // The file system's own second, from a file written now: it stamps a file with the clock of its last tick, a few
 // milliseconds behind Date.now(), so at the start of a second the files below carried the one before (#5377).
 writeFileSync(join(directory,'since'),'');
 const since=String(Math.floor(statSync(join(directory,'since')).ctimeMs/1000));
 writeFileSync(join(volume(paths[2]),'upload'),'uploaded since');
 writeFileSync(join(volume(firstVolume),'agents/notes.db-wal'),'written since');
 writeFileSync(join(volume(firstVolume),'cache/uv/later'),'rebuilt by the Engine');
 writeFileSync(join(volume('gtmworks-folder-first'),'co-first/brief.md'),'changed since the backup');
 writeFileSync(join(volume('gtmworks-folder-first'),'co-first/a name with spaces.md'),'new since the backup');
 writeFileSync(join(volume('gtmworks-folder-first'),'co-first/.cache/later.bin'),'cache');
 writeFileSync(join(volume(paths[0]),'later'),'the database is saved by its own dump');
 // A disk that fills keeps no half archive, and what was stopped starts again.
 const full=spawnSync('sh',['scripts/install.sh','save-since',since,'backups/files.tgz'],{cwd:directory,env:{...env,SAVE_FULL:'1',GTMWORKS_ENGINE_WAIT:'1'},encoding:'utf8'});
 assert.equal(full.status,1,full.stdout+full.stderr);
 assert.match(full.stderr,/Could not save the files written since the backup/);
 assert.equal(existsSync(join(directory,'backups/files.tgz')),false);
 writeFileSync(join(directory,'commands'),'');
 const save=run('save-since',since,'backups/files.tgz');
 assert.equal(save.status,0,save.stderr);
 assert.equal(statSync(join(directory,'backups/files.tgz')).mode & 0o777,0o600);
 const savedFiles=spawnSync('tar',['-tzf',join(directory,'backups/files.tgz')],{encoding:'utf8'}).stdout.trimEnd().split('\n').sort();
 assert.deepEqual(savedFiles.filter(name=>!/\/brief(-again)?\.md$/.test(name)),['engines/first/agents/notes.db','engines/first/agents/notes.db-shm','engines/first/agents/notes.db-wal','var/lib/storage/upload','work/first/co-first/a name with spaces.md']);
 mkdirSync(join(directory,'saved'));
 assert.equal(spawnSync('tar',['-xzf',join(directory,'backups/files.tgz'),'-C',join(directory,'saved')]).status,0);
 assert.equal(readFileSync(join(directory,'saved/work/first/co-first/brief.md'),'utf8'),'changed since the backup');
 // Everything stays stopped for the restore that follows, so nothing is written between the two.
 const saving=readFileSync(join(directory,'commands'),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
 assert.ok(saving.some(command=>command[0]==='stop'&&command.includes('gtmworks-engine-first')&&command.includes('gtmworks-sandbox-first')));
 assert.ok(!saving.some(command=>command.includes('start')||command.includes('up')),JSON.stringify(saving));
 // An archive that is there already is never written over, and a moment that is none is refused, before anything stops.
 writeFileSync(join(directory,'commands'),'');
 for(const args of [[since,'backups/files.tgz'],['yesterday','backups/other.tgz'],[since]]) assert.match(run('save-since',...args).stderr,/Usage: .*save-since/);
 assert.ok(!readFileSync(join(directory,'commands'),'utf8').includes('"stop"'));
 // Nothing written since leaves no archive.
 const none=run('save-since',String(Number(since)+3600),'backups/none.tgz');
 assert.equal(none.status,0,none.stderr);
 assert.match(none.stdout,/^No file was written since the backup\.$/m);
 assert.equal(existsSync(join(directory,'backups/none.tgz')),false);
 rmSync(join(directory,'backups/files.tgz')); rmSync(join(volume(paths[0]),'later')); rmSync(join(volume(paths[2]),'upload'));
 rmSync(join(directory,'volumes/var/lib/postgresql/data/postmaster.pid'));
 for(const path of paths) {
  rmSync(join(directory,'volumes',path,'saved'));
  writeFileSync(join(directory,'volumes',path,'fresh'),'discard');
 }
 for(const volume of [firstVolume,secondVolume]) {
  rmSync(join(directory,'volumes',volume),{recursive:true});
  mkdirSync(join(directory,'volumes',volume));
  writeFileSync(join(directory,'volumes',volume,'fresh'),'discard');
 }
 writeFileSync(join(directory,'.env.install'),'fresh keys');
 const restore=run('restore',archive);
 assert.equal(restore.status,0,restore.stderr);
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),secrets);
 assert.equal(statSync(join(directory,'.env.install')).mode & 0o777,0o600);
 for(const path of paths) {
  assert.deepEqual(readdirSync(join(directory,'volumes',path)),['saved']);
  assert.equal(readFileSync(join(directory,'volumes',path,'saved'),'utf8'),path===paths[0]?'row written at the boundary':'original');
  assert.equal(statSync(join(directory,'volumes',path,'saved')).mode & 0o777,0o640);
 }
 // Each Engine's volume is cleared and put back as it was, its own owners and modes kept, and each Engine's folder and
 // key are back as the archive kept them.
 assert.deepEqual(readdirSync(join(directory,'volumes',firstVolume)).sort(),['agents']);
 assert.equal(readFileSync(join(directory,'volumes',firstVolume,'agents','SOUL.md'),'utf8'),'the team says this');
 assert.equal(statSync(join(directory,'volumes',firstVolume,'agents','SOUL.md')).mode & 0o777,0o600);
 assert.deepEqual(readdirSync(join(directory,'volumes',secondVolume)).sort(),['installs','profiles']);
 assert.equal(readFileSync(join(directory,'volumes',secondVolume,'installs'),'utf8'),'a file, not the folder');
 assert.equal(readFileSync(join(directory,'volumes',secondVolume,'profiles','co-second','memories','MEMORY.md'),'utf8'),'the second team says this');
 assert.equal(withoutFilesRevision(readFileSync(join(directory,'.engines/first/.env'),'utf8')),firstEnv);
 assert.equal(withoutFilesRevision(readFileSync(join(directory,'.engines/second-company/.env'),'utf8')),secondEnv);
 // Each Company's work folder is emptied and put back as the archive kept it, its caches left out (#399).
 const restored=readdirSync(join(directory,'volumes/gtmworks-folder-first/co-first'));
 assert.ok(restored.includes('report.md'),restored.join());
 assert.deepEqual(restored.filter(name=>!['report.md','folder-later'].includes(name)).sort(),['brief-again.md','brief.md'],'both names of one file come back');
 // The brief as it was at the hold, written at the boundary through one of its two names.
 for(const name of ['brief.md','brief-again.md']) assert.equal(readFileSync(join(directory,'volumes/gtmworks-folder-first/co-first',name),'utf8'),'changed at the boundary',name);
 assert.equal(readFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/folder-later/note.md'),'utf8'),'inside');
 assert.deepEqual(readdirSync(join(directory,'volumes/gtmworks-folder-second-company/ag-second/site')).sort(),['index.html','new.html']);
 assert.doesNotMatch(restore.stdout,/Hermes data was not in this backup/);
 assert.match(readFileSync(join(directory,'commands'),'utf8'),/--force-recreate/);
 // Every Engine starts from its own folder again, and the app and the worker join each Engine's network.
 const after=readFileSync(join(directory,'commands'),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
 for(const [name,folder] of [['gtmworks-engine-first','first'],['gtmworks-engine-second-company','second-company']]) {
  assert.ok(after.some(command=>fromOwnRelease(command)===
   `compose --project-name ${name} --env-file .engines/${folder}/.env -f <its release> up -d --wait --wait-timeout 300`),`${name} starts from its own folder`);
  assert.ok(after.some(command=>command.join(' ')===`network connect --alias web ${name} web-id`),after.map(command=>command.join(' ')).join('\n'));
  assert.ok(after.some(command=>command.join(' ')===`network connect ${name} worker-id`),after.map(command=>command.join(' ')).join('\n'));
 }
 writeFileSync(join(directory,'commands'),'');
 const failed=spawnSync('sh',['scripts/install.sh','restore',archive],{cwd:directory,env:{...env,FAIL_EXTRACTION:'1'},encoding:'utf8'});
 assert.equal(failed.status,9,failed.stderr);
 assert.doesNotMatch(readFileSync(join(directory,'commands'),'utf8'),/"up"/);
 // Data that is half back is never started, migrated or backed up, and its own archive goes over it again, where the
 // install it would ask whether it is empty does not run.
 assert.equal(readFileSync(join(directory,'.install-restoring'),'utf8'),`${join(directory,archive)}\n`);
 for(const args of [[],['update'],['backup']]) {
  const refused=run(...args);
  assert.equal(refused.status,1,args.join());
  assert.ok(refused.stderr.includes(`only a part of its data is back. Run it again: gtmworks restore '${join(directory,archive)}'`),refused.stderr);
 }
 assert.equal(run('disks').status,0);
 assert.doesNotMatch(readFileSync(join(directory,'commands'),'utf8'),/"up"|"start"/);
 writeFileSync(join(directory,'volumes',paths[0],'saved'),'half');
 const whole=run('restore',archive);
 assert.equal(whole.status,0,whole.stderr);
 assert.equal(readFileSync(join(directory,'volumes',paths[0],'saved'),'utf8'),'row written at the boundary');
 assert.equal(existsSync(join(directory,'.install-restoring')),false);
 // A name with a line break cannot be one line of tar's list: the backup stops and names it, rather than leave it out
 // (#1803), and writes no archive.
 writeFileSync(join(directory,'volumes/gtmworks-folder-first/co-first/two\nlines.md'),'kept by its Agent');
 const archives=readdirSync(join(directory,'backups')).length;
 const broken=run('backup');
 assert.notEqual(broken.status,0,broken.stdout);
 assert.match(broken.stderr,/A file name holds a line break, so the backup cannot hold it: rename it, then back up again\. work\/first\/co-first\/two\nlines\.md/);
 assert.equal(readdirSync(join(directory,'backups')).length,archives,'no archive is written');
 assert.equal(existsSync(join(directory,'.install-lock')),false);
});

// An archive the release before this one made holds one Engine: its data at opt/data and its key in .engines/first/.env
// (#385). It restores as one Company on the first Engine, the volume the previous release used.
test('an archive from before every Company had its own Engine restores as one Engine at opt/data', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-before-engines-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const paths=['var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage'];
 const tree=join(directory,'tree');
 for(const folder of ['scripts','bin','volumes/opt/data/agents',...paths.map(path=>`volumes/${path}`),
  ...paths.map(path=>`tree/${path}`),'tree/opt/data/agents','tree/.engines/first']) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 copyFileSync('scripts/engine-template.yml',join(directory,'scripts/engine-template.yml'));
 // The image the install recorded: a restore mounts each Company's work disk with it before it writes (#507).
 writeFileSync(join(directory,'.work-sandbox-image'),'gtmworks-work-sandbox:local\n');
 const secrets=Object.entries(generateInstallEnv()).map(([name,value])=>`${name}=${value}`).join('\n');
 writeFileSync(join(directory,'.env.install'),'fresh keys',{mode:0o600});
 writeFileSync(join(tree,'.env.install'),secrets);
 const engineEnv=`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\nENGINE_PLUGIN_REVISION=\n`;
 // The archived Engine file names the install's own database volume and network: only its key is taken, and the file is
 // written again with this release's standard names (#378, X2).
 writeFileSync(join(tree,'.engines/first/.env'),`ENGINE_NAME=gtmworks-engine-evil\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_database\nENGINE_NETWORK=gtmworks-install_default\n`,{mode:0o600});
 for(const path of paths) writeFileSync(join(tree,path,'saved'),'original',{mode:0o640});
 writeFileSync(join(tree,'opt/data/agents/SOUL.md'),'the team says this',{mode:0o600});
 const archive=join(directory,'before-engines.tgz');
 const made=spawnSync('tar',['-czf',archive,'-C',tree,'.env.install','.engines',...paths,'opt/data'],{encoding:'utf8'});
 assert.equal(made.status,0,made.stderr);
 writeFileSync(join(directory,'volumes/opt/data/fresh'),'discard');
 writeFileSync(join(directory,'bin/docker'),`#!/usr/bin/env node
import assert from 'node:assert/strict';
import { appendFileSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const args=process.argv.slice(2),cwd=process.cwd(),root=cwd+'/volumes';
appendFileSync(cwd+'/commands',JSON.stringify(args)+'\\n');
${archiveReadHere}
if(args.includes('{{.State.Health.Status}}')) { console.log('healthy'); process.exit(0); }
if(args.some(arg=>String(arg).includes('/data/ssh/id_ed25519'))) { console.log('client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost'); process.exit(0); }
// Nothing Docker is restarting: the backup holds what runs (#3079).
if(args.includes('ps')&&(args.includes('restarting')||args.includes('status=restarting'))) process.exit(0);
if(args[0]==='compose') {
 if(args.includes('ps')) console.log(args.at(-1)+'-id');
 if(args.includes('psql')) {
  const sql=args.join(' ');
  if(sql.includes('agents shape')) console.log('new');
  else if(sql.includes('moved main agents')) console.log('0');
  else if(sql.includes('moved main companies')) console.log('');
  else if(sql.includes('new profile agents')) console.log('0');
  else console.log(args.some(arg=>arg.includes('select e.address'))?'http://gtmworks-engine-first:8642':'t');
 }
} else if(args.includes('${alpineImage}')) {
 const command=args.slice(args.indexOf('${alpineImage}')+1);
 // The first Engine's data goes into the volume its own folder names, mounted at opt/data as before #386.
 if(command[0]==='sh') assert.ok(args.includes('gtmworks-install_hermes:/opt/data'),args.join(' '));
 if(command[0]==='tar' && command[1]==='-xzpf' && command.includes('.engines')) {
  const child=spawnSync(command[0],[...command.slice(1,command.indexOf('-C')).map(arg=>arg.replaceAll('/backup/',cwd+'/.install-lock/')),'-C',cwd,'.engines'],{stdio:'inherit'});
  process.exit(child.status ?? 1);
 }
 const mapped=command.map(arg=>arg==='/' ? root : arg
  .replaceAll('/backup/',cwd+'/.install-lock/')
  .replaceAll('/var/lib/',root+'/var/lib/')
  .replaceAll('/etc/postgresql-custom',root+'/etc/postgresql-custom')
  .replaceAll('/opt/data',root+'/opt/data')
  .replaceAll('/engines',root+'/engines')
  .replaceAll('-C / ','-C '+root+' '));
 const child=spawnSync(mapped[0],mapped.slice(1),{stdio:'inherit'});
 process.exit(child.status ?? 1);
}
`,{mode:0o755});
 const env={...process.env,PATH:`${directory}/bin:${process.env.PATH}`};
 const restored=spawnSync('sh',['scripts/install.sh','restore',archive],{cwd:directory,env,encoding:'utf8'});
 assert.equal(restored.status,0,restored.stderr);
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),secrets);
 // The one Engine's data went back into the first Engine's volume, cleared first.
 assert.deepEqual(readdirSync(join(directory,'volumes/opt/data')).sort(),['agents']);
 assert.equal(readFileSync(join(directory,'volumes/opt/data/agents/SOUL.md'),'utf8'),'the team says this');
 assert.equal(withoutFilesRevision(readFileSync(join(directory,'.engines/first/.env'),'utf8')),engineEnv);
 for(const path of paths) assert.equal(readFileSync(join(directory,'volumes',path,'saved'),'utf8'),'original');
 assert.doesNotMatch(restored.stdout,/Hermes data was not in this backup/);
 const commands=readFileSync(join(directory,'commands'),'utf8').trimEnd().split('\n').map(line=>JSON.parse(line));
 assert.ok(commands.some(command=>fromOwnRelease(command)==='compose --project-name gtmworks-engine-first --env-file .engines/first/.env -f <its release> up -d --wait --wait-timeout 300'),'the first Engine starts from its own folder');
});

// An archive made before the Agents' data was included still restores, says what it lacks, and refuses an unknown entry.
test('an archive made before Hermes data was included restores, says what it lacks, and still refuses an unknown entry', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-old-backup-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const paths=['var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage'];
 const tree=join(directory,'tree');
 for(const folder of ['scripts','bin','volumes/opt/data',...paths.map(path=>`volumes/${path}`),...paths.map(path=>`tree/${path}`)]) mkdirSync(join(directory,folder),{recursive:true});
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyFileSync('scripts/engine-template.yml',join(directory,'scripts/engine-template.yml')); copyRepository(directory);
 const secrets=Object.entries({...generateInstallEnv(),HERMES_API_KEY:'a1'.repeat(32)}).map(([name,value])=>`${name}=${value}`).join('\n');
 writeFileSync(join(directory,'.env.install'),'fresh keys',{mode:0o600});
 for(const path of paths) writeFileSync(join(tree,path,'saved'),'original',{mode:0o640});
 writeFileSync(join(tree,'.env.install'),secrets);
 // The archive the installer made before #349: the four paths, and no opt/data.
 const archive=join(directory,'old.tgz');
 const made=spawnSync('tar',['-czf',archive,'-C',tree,'.env.install',...paths],{encoding:'utf8'});
 assert.equal(made.status,0,made.stderr);
 writeFileSync(join(directory,'volumes/opt/data/running'),'kept');
 writeFileSync(join(directory,'bin/docker'),`#!/usr/bin/env node
 import assert from 'node:assert/strict';
 import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
 import { spawnSync } from 'node:child_process';
 const args=process.argv.slice(2),cwd=process.cwd(),root=cwd+'/volumes';
 appendFileSync(cwd+'/commands',JSON.stringify(args)+'\\n');
${archiveReadHere}
if(args.includes('{{.State.Health.Status}}')) { console.log('healthy'); process.exit(0); }
if(args.some(arg=>String(arg).includes('/data/ssh/id_ed25519'))) { console.log('client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost'); process.exit(0); }
 // Nothing Docker is restarting: the backup holds what runs (#3079).
if(args.includes('ps')&&(args.includes('restarting')||args.includes('status=restarting'))) process.exit(0);
if(args[0]==='compose') {
  if(args.includes('stop')) writeFileSync(cwd+'/stopped','yes');
  if(args.includes('up')) { writeFileSync(cwd+'/stopped','no'); if(args.includes('--force-recreate')) writeFileSync(cwd+'/env-at-up',readFileSync(cwd+'/.env.install')); }
  if(args.includes('ps')) console.log(args.at(-1)+'-stopped');
  if(args.includes('psql')) {
  const sql=args.join(' ');
  if(sql.includes('agents shape')) console.log('new');
  else if(sql.includes('moved main agents')) console.log('0');
  else if(sql.includes('moved main companies')) console.log('');
  else if(sql.includes('new profile agents')) console.log('0');
  else console.log(args.some(arg=>arg.includes('select e.address'))?'http://gtmworks-engine-first:8642':'t');
 }
 } else if(args.includes('${alpineImage}')) {
  const command=args.slice(args.indexOf('${alpineImage}')+1);
  if(args.includes('--volumes-from')) assert.ok(args.includes('gtmworks-install_hermes:/opt/data'),'the Engine volume is restored too');
  const mapped=command.map(arg=>arg==='/' ? root : arg
   .replaceAll('/backup/',cwd+'/.install-lock/')
   .replaceAll('/var/lib/',root+'/var/lib/')
   .replaceAll('/etc/postgresql-custom',root+'/etc/postgresql-custom')
   .replaceAll('-C / ','-C '+root+' '));
  const child=spawnSync(mapped[0],mapped.slice(1),{stdio:'inherit'});
  process.exit(child.status ?? 1);
 }
 `,{mode:0o755});
 const env={...process.env,PATH:`${directory}/bin:${process.env.PATH}`};
 const run=(...args)=>spawnSync('sh',['scripts/install.sh',...args],{cwd:directory,env,encoding:'utf8'});
 const restored=run('restore',archive);
 assert.equal(restored.status,0,restored.stderr);
 const lines=restored.stdout.split('\n').filter(line=>/Hermes data/.test(line));
 assert.equal(lines.length,1,restored.stdout);
 assert.match(lines[0],/The Agents' Hermes data was not in this backup/);
 // Nothing replaced the Engine's running data, and the rest of the archive went in.
 assert.equal(readFileSync(join(directory,'volumes/opt/data/running'),'utf8'),'kept');
 // This archive holds no .engines/: its Engine key comes back in .env.install and the installer moves it into the
 // Engine's own file, as an update does (#385).
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),`${secrets.replace(`\nHERMES_API_KEY=${'a1'.repeat(32)}`,'')}\n`);
 assert.equal(withoutFilesRevision(readFileSync(join(directory,'.engines/first/.env'),'utf8')),`ENGINE_NAME=gtmworks-engine-first\nENGINE_KEY=${'a1'.repeat(32)}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\nENGINE_PLUGIN_REVISION=\n`);
 // The key had left .env.install before web and the worker were recreated (#378, X3): a pre-#385 archive's key is
 // never in their environment for even one start.
 assert.doesNotMatch(readFileSync(join(directory,'env-at-up'),'utf8'),/HERMES_API_KEY=/, 'the containers start with no Engine key in their environment');
 for(const path of paths) assert.equal(readFileSync(join(directory,'volumes',path,'saved'),'utf8'),'original');
 // An entry outside the backup is still refused before anything is replaced.
 writeFileSync(join(directory,'.env.install'),'fresh keys');
 mkdirSync(join(tree,'home'));
 writeFileSync(join(tree,'home/x'),'x');
 const unknown=join(directory,'unknown.tgz');
 const madeUnknown=spawnSync('tar',['-czf',unknown,'-C',tree,'.env.install',...paths,'home/x'],{encoding:'utf8'});
 assert.equal(madeUnknown.status,0,madeUnknown.stderr);
 const refused=run('restore',unknown);
 assert.notEqual(refused.status,0);
 assert.match(refused.stderr,/Unrecognised backup\./);
 assert.equal(readFileSync(join(directory,'.env.install'),'utf8'),'fresh keys');
});

// A gzip archive has no index, so each question asked of it apart reads it from start to end: with three Engines the
// check read a 5 GB archive six times and copied it once (#4340). It asks everything in one pass, however many Engines
// the archive holds, and what that pass takes out is each Engine's own file. The tools are the host's own on a real archive.
test('the backup check reads the whole archive once, however many Engines it holds', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-check-once-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['scripts','bin']) mkdirSync(join(directory,folder));
 copyFileSync('scripts/install.sh',join(directory,'scripts/install.sh')); copyRepository(directory);
 // The one helper is run for real, and any other run of the helper image is counted too: a line each.
 writeFileSync(join(directory,'bin/docker'),`#!/usr/bin/env node
import { appendFileSync, readdirSync } from 'node:fs';
const args=process.argv.slice(2);
process.on('exit',()=>appendFileSync('taken',readdirSync('.install-lock/checked').sort().join(' ')));
if(args[0]==='run') appendFileSync('reads','read\\n');
${archiveReadHere}
`,{mode:0o755});
 // BusyBox tee moves 1 KB at a time, which made this read longer than the compression (#5816): the read uses none.
 writeFileSync(join(directory,'bin/tee'),'#!/bin/sh\nexit 1\n',{mode:0o755});
 const pack=(name,engines,change=()=>{})=>{
  const tree=join(directory,name);
  for(const folder of ['var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage']) mkdirSync(join(tree,folder),{recursive:true});
  writeFileSync(join(tree,'.env.install'),'KEYS=kept\n');
  writeFileSync(join(tree,'engines.list'),engines.join('\n')+'\n');
  for(const engine of engines) {
   for(const folder of ['engines','work','.engines']) mkdirSync(join(tree,folder,engine),{recursive:true});
   writeFileSync(join(tree,'.engines',engine,'.env'),`ENGINE_KEY=${'a1'.repeat(32)}\nSANDBOX_DISK=10g\n`);
  }
  change(tree);
  const archive=join(directory,`${name}.tgz`);
  const made=spawnSync('tar',['-czf',archive,'-C',tree,'.env.install','engines.list','.engines','engines','work','var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage'],{encoding:'utf8'});
  assert.equal(made.status,0,made.stderr);
  return archive;
 };
 const run=archive=>{
  for(const file of ['reads','taken']) writeFileSync(join(directory,file),'');
  const result=spawnSync('sh',['scripts/install.sh','check-restore',archive],{cwd:directory,env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`},encoding:'utf8',timeout:60_000});
  return {...result,reads:readFileSync(join(directory,'reads'),'utf8').split('\n').filter(Boolean).length};
 };
 const three=['first','second','third'];
 for(const [name,engines] of [['three',three],['one',['first']]]) {
  // A file far larger than a pipe holds, so the bytes reach every reader in many parts.
  const whole=run(pack(name,engines,tree=>writeFileSync(join(tree,'var/lib/storage/large'),randomBytes(5_000_001))));
  assert.equal(whole.status,0,whole.stderr);
  assert.equal(whole.stdout,'The backup can be restored.\n');
  assert.equal(whole.reads,1,`an archive of ${engines.length} Engines is read once`);
  assert.equal(readFileSync(join(directory,'taken'),'utf8'),['engines.list',...engines.map(engine=>`engine.${engine}`).sort(),'entries','env.install','listing'].sort().join(' '),'nothing of the archive is unpacked but the small files the check reads');
 }
 // Each Engine is judged by its own file, which one pass over them all must not mix.
 const badKey=run(pack('bad-key',three,tree=>writeFileSync(join(tree,'.engines/second/.env'),'ENGINE_KEY=short\n')));
 assert.equal(badKey.status,1);
 assert.equal(badKey.stderr,"The backup's Engine second has no usable key.\n");
 const badLimits=run(pack('bad-limits',three,tree=>writeFileSync(join(tree,'.engines/third/.env'),`ENGINE_KEY=${'a1'.repeat(32)}\nSANDBOX_DISK=all of it\n`)));
 assert.equal(badLimits.status,1);
 assert.match(badLimits.stderr,/^The backup's Engine third names sandbox limits that are not usable\.$/m);
 // A key that is a link is refused as every link is, and what it points at is never read.
 writeFileSync(join(directory,'outside'),`ENGINE_KEY=${'b2'.repeat(32)}\n`);
 const linked=run(pack('linked',three,tree=>{ rmSync(join(tree,'.engines/second/.env')); symlinkSync(join(directory,'outside'),join(tree,'.engines/second/.env')); }));
 assert.equal(linked.status,1);
 assert.match(linked.stderr,/^Unsafe backup path\. The first refused entry: l.* \.engines\/second\/\.env -> /m);
 // An archive whose members cannot all be unpacked is still refused in the listing's own words: here the settings are a
 // link and a folder at once.
 const twice=pack('twice',three,tree=>{ mkdirSync(join(tree,'settings')); writeFileSync(join(tree,'settings/x'),'x'); });
 const unpacked=join(directory,'twice');
 rmSync(join(unpacked,'.env.install')); symlinkSync(join(directory,'outside'),join(unpacked,'.env.install'));
 const remade=spawnSync('tar',['-czf',twice,'-C',unpacked,'.env.install','--transform=s#^settings#.env.install#','settings','engines.list','.engines','engines','work','var/lib/postgresql/data','etc/postgresql-custom','var/lib/storage'],{encoding:'utf8'});
 assert.equal(remade.status,0,remade.stderr);
 const both=run(twice);
 assert.equal(both.status,1);
 assert.match(both.stderr,/^Unsafe backup path\. The first refused entry: l.* \.env\.install -> /m);
 // A Node that cannot start (no memory left) leaves the archive unread: said at once, never waited on for good.
 writeFileSync(join(directory,'bin/node'),`#!/bin/sh\n[ "$1" != -e ] || exit 1\nexec '${process.execPath}' "$@"\n`,{mode:0o755});
 const unstarted=run(join(directory,'three.tgz'));
 rmSync(join(directory,'bin/node'));
 assert.equal(unstarted.status,1);
 assert.match(unstarted.stderr,/^Could not read the backup\.$/m);
 // An archive cut short is unreadable, never a small one.
 const cut=join(directory,'cut.tgz'),complete=readFileSync(join(directory,'three.tgz'));
 writeFileSync(cut,complete.subarray(0,complete.length-20));
 const unread=run(cut);
 assert.equal(unread.status,1);
 assert.match(unread.stderr,/^Could not read the backup\.$/m);
 assert.equal(existsSync(join(directory,'.install-lock')),false);
});

// The archive is written while gtmworks serves, often on the same disk: it stops before the last of it, and its helper
// keeps no log, as Docker wrote the whole archive there a second time, as text over four times its size.
test('the archive never takes the last of the disk, and is written once', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-archive-room-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['bin','.install-lock']) mkdirSync(join(directory,folder));
 const install=readFileSync('scripts/install.sh','utf8'),from=(/** @type {string} */ opens)=>{ const start=install.indexOf(opens); return install.slice(start,install.indexOf('\n}\n',start)+3); };
 const script=from('helper_gone() {')+from('backup_helper=');
 writeFileSync(join(directory,'bin/docker'),'#!/bin/sh\nprintf "%s\\n" "$1 $2 $3 $4 $5 $6" >> commands\n[ "$1" = run ] || exit 0\nhead -c 3000000 /dev/zero; exit "${HELPER_EXIT:-0}"\n',{mode:0o755});
 writeFileSync(join(directory,'bin/df'),'#!/bin/sh\nprintf "Filesystem 1M-blocks Used Available\\n/dev/x 100000 1 %s 1%% /\\n" "$FREE"\n',{mode:0o755});
 const run=(/** @type {Record<string,string>} */ extra)=>{ writeFileSync(join(directory,'commands'),'');
  return spawnSync('sh',['-c',`set -eu\nbackup_staging=staging alpine_image=alpine backup_spare=1024\n${script}backup_compress && echo archived`],{cwd:directory,encoding:'utf8',env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,...extra}}); };
 const whole=run({FREE:'2000'});
 assert.equal(whole.stdout,'archived\n',whole.stderr);
 assert.equal(statSync(join(directory,'.install-lock/backup.tgz')).size,3000000);
 assert.match(readFileSync(join(directory,'commands'),'utf8'),/^run --rm --name gtmworks-install-backup-archive --log-driver none$/m);
 for(const free of ['1026','1024','3']) {
  const short=run({FREE:free});
  assert.equal(short.status,1,free);
  assert.match(short.stderr,/^Not enough free space in .* for the backup: its archive needs more than the [12] MB it may take there, as 1024 MB stay for gtmworks itself\./m);
  assert.ok(statSync(join(directory,'.install-lock/backup.tgz')).size<=2*1048576);
  assert.match(readFileSync(join(directory,'commands'),'utf8').trimEnd(),/\nrm -f gtmworks-install-backup-archive$/,'the helper that still reads is ended');
 }
 const failed=run({FREE:'2000',HELPER_EXIT:'1'});
 assert.equal(failed.status,1);
 assert.match(failed.stderr,/^The backup could not compress the archive \(is the disk full\?\), so nothing was archived\.$/m);
});

test('an archive takes a backup\'s name only once all of it is there', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-archive-place-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 for(const folder of ['bin','.install-lock','disk']) mkdirSync(join(directory,folder));
 const install=readFileSync('scripts/install.sh','utf8'),start=install.indexOf('backup_place() {'),script=install.slice(start,install.indexOf('\n}\n',start)+3);
 // mv to another disk is a copy: this one is cut off half way by a full one.
 writeFileSync(join(directory,'bin/mv'),'#!/bin/sh\n[ -z "${FULL:-}" ] || { head -c 4 "$1" > "$2"; echo "mv: write error: No space left on device" >&2; exit 1; }\nPATH=/usr/bin:/bin exec mv "$@"\n',{mode:0o755});
 const run=(/** @type {Record<string,string>} */ extra)=>{ writeFileSync(join(directory,'.install-lock/backup.tgz'),'the whole archive');
  return spawnSync('sh',['-c',`set -eu\n${script}backup_place disk && printf %s "$archive"`],{cwd:directory,encoding:'utf8',env:{...process.env,PATH:`${directory}/bin:${process.env.PATH}`,...extra}}); };
 const full=run({FULL:'yes'});
 assert.equal(full.status,1);
 assert.match(full.stderr,/No space left on device\nThe archive could not be put in disk \(.*\), so nothing was archived\./);
 assert.deepEqual(readdirSync(join(directory,'disk')),[],'nothing of it is left');
 const whole=run({});
 assert.equal(whole.status,0,whole.stderr);
 assert.match(whole.stdout,/^disk\/gtmworks-\d{8}T\d{6}Z-\d+\.tgz$/);
 assert.equal(readFileSync(join(directory,whole.stdout),'utf8'),'the whole archive');
 assert.equal(readdirSync(join(directory,'disk')).length,1);
 // What a power cut left goes with the next backup there; a copy still being written (another machine's, into a shared
 // folder) and a person's own file stay.
 rmSync(join(directory,'disk'),{recursive:true}); mkdirSync(join(directory,'disk'));
 const cut='gtmworks-20260101T000000Z-1.tgz.part', live='gtmworks-20260101T000000Z-2.tgz.part', own='notes.tgz.part';
 const before=new Date(Date.now()-2*3600*1000);
 for(const name of [cut,live,own]) writeFileSync(join(directory,'disk',name),'half');
 for(const name of [cut,own]) utimesSync(join(directory,'disk',name),before,before);
 assert.equal(run({}).status,0);
 assert.deepEqual(readdirSync(join(directory,'disk')).filter(name=>name.endsWith('.part')).sort(),[live,own]);
});

// ADR 0048: Git makes a copy on the same disk out of second names, and that copy was broken after a restore. tar writes a
// second name as a link, which a restore refuses, so the helper's own script runs here over a staging folder.
test('a file with several names is in the archive under each of them, and never as a link', t => {
 const directory=mkdtempSync(join(tmpdir(),'gtmworks-names-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const staging=join(directory,'staging'), data=join(staging,'data');
 mkdirSync(join(data,'work/first/copy'),{recursive:true}); mkdirSync(join(directory,'tmp'));
 const files=['work/first/plan -> 1.txt','work/first/copy/plan.txt','work/first/copy/third.txt','work/first/alone.txt'];
 writeFileSync(join(data,files[0]),'the plan',{mode:0o640}); utimesSync(join(data,files[0]),1e9,1e9);
 for(const name of files.slice(1,3)) linkSync(join(data,files[0]),join(data,name));
 writeFileSync(join(data,files[3]),'alone');
 writeFileSync(join(staging,'entries'),['work','work/first','work/first/copy',...files].join('\n')+'\n');
 const install=readFileSync('scripts/install.sh','utf8'), start=install.indexOf('backup_compress() {');
 const script=(/sh -ec '\n([^]*?)\n {2}' \|\|/.exec(install.slice(start))?.[1]??'').replaceAll('/tmp/',`${directory}/tmp/`).replaceAll('/staging',staging);
 assert.match(script,/tar -czf -/);
 const made=spawnSync('sh',['-ec',script],{env:{...process.env,BACKUP_SLOW:''}});
 assert.equal(made.status,0,String(made.stderr));
 writeFileSync(join(directory,'backup.tgz'),made.stdout);
 const listed=spawnSync('tar',['-tvzf',join(directory,'backup.tgz')],{encoding:'utf8'}).stdout.trimEnd().split('\n');
 assert.equal(listed.length,7); assert.deepEqual(listed.filter(line=>/^[lh]| link to /.test(line)),[],'no link member');
 mkdirSync(join(directory,'back')); assert.equal(spawnSync('tar',['-xpzf',join(directory,'backup.tgz'),'-C',join(directory,'back')]).status,0);
 for(const name of files.slice(0,3)) {
  const file=join(directory,'back',name), at=statSync(file);
  assert.deepEqual([readFileSync(file,'utf8'),at.mode&0o777,at.mtimeMs,at.nlink],['the plan',0o640,1e12,1],name);
 }
});
