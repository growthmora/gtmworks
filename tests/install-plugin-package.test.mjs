import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pluginFiles, pluginRevision, statedRevision, writePackage } from '../lib/engine/plugin-package.mjs';

// #3206: the installer writes gtmworks's plugin package (lib/engine/plugin-package.mjs) before every Engine file names its
// revision, so the revision each Engine's file names, the one its package's plugin.yaml states and the one the app
// computes from the release's source (lib/engine/plugin.mjs readOfferedPlugin) are one. A plugin-only update changes it,
// and a rollback brings the previous package back byte for byte. The installer's own functions run here; the stand-in for
// Docker runs the node image's one command against the install's own lib/, as its read-only mount at /code shows it.

const install=readFileSync('scripts/install.sh','utf8');
const fn=name=>{
 const start=install.indexOf(`\n${name}() {`);
 assert.ok(start>=0,name);
 if(install.slice(start+1).match(/^[a-z_]+\(\) \{ [^\n]*\}\n/)) return install.slice(start+1,install.indexOf('\n',start+1)+1);
 return install.slice(start+1,install.indexOf('\n}\n',start)+3);
};
const packageLine=/^plugin_package=.*$/m.exec(install)?.[0];
const shell=[
 'node_image=node-image',packageLine,...['agents_releases','agents_release_file','engine_release_names'].map(name=>new RegExp(`^${name}=.*$`,'m').exec(install)?.[0]),
 // The node image's command, run with the read-only mount's /code as the install's lib/, and refused if it is anything
 // but the one the installer is meant to run: a container that writes nothing on the host's disk.
 'docker() { [ "$*" = "run --rm -v $PWD/lib:/code:ro $node_image node /code/engine/plugin-package-write.mjs manifest /code/engine/gtmworks-plugin" ] || { echo "unexpected docker $*" >&2; return 1; }; [ -z "\${DOCKER_FAILS:-}" ] || return 1; node lib/engine/plugin-package-write.mjs manifest lib/engine/gtmworks-plugin; }',
 'engine_template=scripts/engine-template.yml', 'keep_previous_release() { :; }','keep_sandbox_parts() { :; }','release_image=',
 ...['engine_folder','engine_names','package_plugin','plugin_release_revision','engine_plugin_revision','engine_files_revision','engine_named_files_revision','set_engine_line','template_name','agents_folder_of','engine_release_lines','agents_release','work_sandbox_ref','engine_line','engine_template_of','set_engine_release','previous_engine_kept','refuse_plugin_not_one_release','write_engine_env','write_plugin_revisions','keep_previous_engine','previous_engine_files_kept_back'].map(fn),
].join('\n');
const attempt=(dir,body,env={})=>spawnSync('sh',['-c',`umask 077\n${shell}\n${body}`],{cwd:dir,encoding:'utf8',env:{...process.env,...env}});
const run=(dir,body)=>{
 const ran=attempt(dir,body);
 assert.equal(ran.status,0,ran.stderr);
 return ran.stdout.trim();
};
const releaseFolder=resolve('lib/engine/gtmworks-plugin');
const installFolder=t=>{
 const dir=mkdtempSync(join(tmpdir(),'gtmworks-install-plugin-'));
 t.after(()=>rmSync(dir,{recursive:true,force:true}));
 mkdirSync(join(dir,'lib/engine'),{recursive:true});
 cpSync(releaseFolder,join(dir,'lib/engine/gtmworks-plugin'),{recursive:true,filter:path=>!path.includes('__pycache__')});
 for(const folder of ['scripts','.install-lock']) mkdirSync(join(dir,folder));
 writeFileSync(join(dir,'scripts/engine-template.yml'),'services: {}\n');
 for(const file of ['plugin-package.mjs','plugin-package-write.mjs']) cpSync(resolve('lib/engine',file),join(dir,'lib/engine',file));
 return dir;
};
const envRevision=(dir,name='first')=>/^ENGINE_PLUGIN_REVISION=(.*)$/m.exec(readFileSync(join(dir,`.engines/${name}/.env`),'utf8'))?.[1];
const sourceRevision=async dir=>pluginRevision(await pluginFiles(join(dir,'lib/engine/gtmworks-plugin')));
const packaged=dir=>join(dir,'.engines/.gtmworks-plugin');

test('an install writes the package before the Engine\'s file, and the file, the package and the app name one revision', async t => {
 const dir=installFolder(t);
 run(dir,'write_engine_env first key-1 volume-1 network-1');
 const revision=await sourceRevision(dir);
 assert.equal(envRevision(dir),revision,'the Engine\'s file names the source\'s revision');
 assert.equal(statedRevision(readFileSync(join(packaged(dir),'plugin.yaml'),'utf8')),revision,'the package it mounts states it');
 assert.equal(revision,pluginRevision(await pluginFiles(releaseFolder)),'the app computes the same from the release\'s source');
 assert.equal(statedRevision(readFileSync(join(dir,'lib/engine/gtmworks-plugin/plugin.yaml'),'utf8')),'','the source stays unstamped');
 // The installer runs under umask 077; the Engine's user (10000) still reads the package it mounts.
 assert.equal(statSync(packaged(dir)).mode&0o777,0o755);
 assert.equal(statSync(join(packaged(dir),'__init__.py')).mode&0o777,0o644);
 assert.deepEqual(run(dir,'engine_names').split('\n'),['first'],'the package is no Engine of its own');
 // The installer's package is the contract's, byte for byte, a Python cache in the source left out as the contract leaves it.
 mkdirSync(join(dir,'lib/engine/gtmworks-plugin/__pycache__'));
 writeFileSync(join(dir,'lib/engine/gtmworks-plugin/__pycache__/marks.cpython-311.pyc'),'cache');
 run(dir,'package_plugin');
 const contract=join(dir,'contract');
 await writePackage(join(dir,'lib/engine/gtmworks-plugin'),contract);
 const read=async folder=>(await pluginFiles(folder)).map(file=>`${file.path}\0${file.data.toString('base64')}`);
 assert.deepEqual(await read(packaged(dir)),await read(contract),'the installer writes the contract\'s package');
 assert.equal(existsSync(join(packaged(dir),'__pycache__')),false);
});

test('a Company added on the same release leaves the mounted package untouched, and a packaging that fails leaves it whole', async t => {
 const dir=installFolder(t);
 run(dir,'write_engine_env first key-1 volume-1 network-1');
 const yaml=join(packaged(dir),'plugin.yaml');
 const held=statSync(yaml).ino;
 const before=readFileSync(yaml);
 // The same release: its package is the same, so the folder the first Engine mounts is not written again (#3353).
 run(dir,'write_engine_env second key-2 volume-2 network-2');
 assert.equal(statSync(yaml).ino,held,'the mounted package is not rewritten');
 assert.equal(envRevision(dir,'second'),envRevision(dir,'first'));
 // A packaging that fails stops the Company's Engine file and leaves the mounted package as the first Engine loaded it.
 appendFileSync(join(dir,'lib/engine/gtmworks-plugin/marks.py'),'\n# changed\n');
 const failed=attempt(dir,'write_engine_env third key-3 volume-3 network-3',{DOCKER_FAILS:'1'});
 assert.notEqual(failed.status,0,'the Engine file is not written');
 assert.equal(existsSync(join(dir,'.engines/third/.env')),false);
 assert.deepEqual(readFileSync(yaml),before,'the mounted package is whole');
 assert.doesNotMatch(readFileSync(join(packaged(dir),'marks.py'),'utf8'),/# changed/);
 assert.equal(existsSync(join(dir,'.engines/.gtmworks-plugin-staged')),false,'nothing staged is left behind');
 // Staging succeeds, but the package differs from the one the running Engines mount: a Company add never replaces it,
 // so no final copy can leave it half written (#3353). It stops before its Engine's file, saying what to run.
 const refused=attempt(dir,'operation=company; write_engine_env fourth key-4 volume-4 network-4');
 assert.notEqual(refused.status,0);
 assert.match(refused.stderr,/run the install command first, then add the Company/);
 assert.equal(existsSync(join(dir,'.engines/fourth/.env')),false);
 assert.deepEqual(readFileSync(yaml),before,'the mounted package is still the one the Engines loaded');
 assert.equal(statSync(yaml).ino,held);
 assert.equal(existsSync(join(dir,'.engines/.gtmworks-plugin-staged')),false);
 // The install or update that brings the changed plugin writes it.
 run(dir,'write_plugin_revisions');
 assert.match(readFileSync(join(packaged(dir),'marks.py'),'utf8'),/# changed/);
 // A mount left without its plugin.yaml (an update stopped mid-copy) is not the Company add's to repair either.
 rmSync(yaml);
 const incomplete=attempt(dir,'operation=company; write_engine_env fifth key-5 volume-5 network-5');
 assert.notEqual(incomplete.status,0);
 assert.equal(existsSync(join(dir,'.engines/fifth/.env')),false);
 assert.equal(existsSync(yaml),false,'nothing is published into the mount the running Engines name');
});

test('a run stopped between its copy and its chmod leaves nothing unreadable: the next run repairs the modes in place', t => {
 const dir=installFolder(t);
 run(dir,'write_engine_env first key-1 volume-1 network-1');
 const file=join(packaged(dir),'acts.py');
 const held=statSync(file).ino;
 chmodSync(file,0o600);
 chmodSync(join(packaged(dir),'dashboard'),0o700);
 // The same bytes: nothing is rewritten, but the Engine's user reads every file again.
 run(dir,'write_plugin_revisions');
 assert.equal(statSync(file).ino,held,'the file itself is kept');
 assert.equal(statSync(file).mode&0o777,0o644);
 assert.equal(statSync(join(packaged(dir),'dashboard')).mode&0o777,0o755);
});

test('a plugin-only update names a new revision, and its rollback brings the previous package and revision back byte for byte', async t => {
 const dir=installFolder(t);
 run(dir,'write_engine_env first key-1 volume-1 network-1; write_engine_env second key-2 volume-2 network-2');
 const before=envRevision(dir);
 const previousYaml=readFileSync(join(packaged(dir),'plugin.yaml'));
 const folder=statSync(packaged(dir)).ino;
 // The update keeps the previous release's files, then brings its own: one plugin file changed, nothing else.
 run(dir,'keep_previous_engine');
 appendFileSync(join(dir,'lib/engine/gtmworks-plugin/marks.py'),'\n# the next release\n');
 run(dir,'write_plugin_revisions');
 const after=await sourceRevision(dir);
 assert.notEqual(after,before,'a changed plugin file is a new revision');
 for(const name of ['first','second']) assert.equal(envRevision(dir,name),after,`${name}'s file names it, so Compose recreates its Engine`);
 assert.equal(statedRevision(readFileSync(join(packaged(dir),'plugin.yaml'),'utf8')),after,'the package states it');
 assert.match(readFileSync(join(packaged(dir),'marks.py'),'utf8'),/the next release/,'the package carries the new file');
 assert.equal(statSync(packaged(dir)).ino,folder,'in the folder a running Engine mounts');
 // The update's Engines do not start: the previous release comes back.
 run(dir,'previous_engine_files_kept_back');
 for(const name of ['first','second']) assert.equal(envRevision(dir,name),before,`${name}'s file names the previous revision again`);
 assert.deepEqual(readFileSync(join(packaged(dir),'plugin.yaml')),previousYaml,'the previous package\'s plugin.yaml, byte for byte');
 assert.doesNotMatch(readFileSync(join(packaged(dir),'marks.py'),'utf8'),/the next release/,'and its files');
 assert.doesNotMatch(readFileSync(join(dir,'lib/engine/gtmworks-plugin/marks.py'),'utf8'),/the next release/,'the source goes back with it');
 assert.equal(statSync(packaged(dir)).ino,folder,'still in the folder the Engine mounts');
 assert.equal(await sourceRevision(dir),before,'the previous app computes the revision its Engines loaded');
});

test('a rollback to a release before #3206 puts its own stamped source back and takes this release\'s package out', async t => {
 const dir=installFolder(t);
 // The previous release kept its revision in its source's plugin.yaml and mounted the source itself; it had no package.
 const yaml=join(dir,'lib/engine/gtmworks-plugin/plugin.yaml');
 const old=readFileSync(yaml,'utf8').replace(/"\n/,` Revision ${await sourceRevision(dir)}."\n`);
 writeFileSync(yaml,old);
 mkdirSync(join(dir,'.engines/first'),{recursive:true});
 writeFileSync(join(dir,'.engines/first/.env'),`ENGINE_PLUGIN_REVISION=${await sourceRevision(dir)}\n`);
 run(dir,'keep_previous_engine');
 assert.equal(existsSync(join(dir,'.install-lock/previous-engine/gtmworks-plugin-package')),false,'no package to keep');
 // This release's source arrives unstamped and changed, and its package is written.
 writeFileSync(yaml,old.replace(/ Revision [0-9a-f]{12}\./,''));
 appendFileSync(join(dir,'lib/engine/gtmworks-plugin/names.py'),'\n# this release\n');
 run(dir,'write_plugin_revisions');
 assert.equal(existsSync(join(packaged(dir),'plugin.yaml')),true);
 run(dir,'previous_engine_files_kept_back');
 assert.equal(readFileSync(yaml,'utf8'),old,'the previous release\'s own plugin.yaml, its revision in it');
 assert.equal(existsSync(packaged(dir)),false,'this release\'s package goes');
 assert.equal(envRevision(dir),statedRevision(old),'its Engine\'s file names the revision its source states');
});

test('a release with no plugin writes no package and names no revision', t => {
 const dir=installFolder(t);
 rmSync(join(dir,'lib/engine/gtmworks-plugin'),{recursive:true});
 run(dir,'write_engine_env first key-1 volume-1 network-1');
 assert.equal(envRevision(dir),'');
 assert.equal(existsSync(packaged(dir)),false);
});

// #4492: what an Engine runs from is a folder of its own release, never written again, so a release put in place while an
// Engine still waits changes nothing that Engine reads when it starts by itself.
test('each release has a folder of its own, named by what is in it, that the next release leaves as it was', t => {
 const dir=installFolder(t);
 const line=(name,company='first')=>new RegExp(`^${name}=(.*)$`,'m').exec(readFileSync(join(dir,`.engines/${company}/.env`),'utf8'))[1];
 run(dir,'write_engine_env first key-1 volume-1 network-1');
 const template=line('ENGINE_TEMPLATE'), folder=join(dir,template,'../..');
 assert.match(template,new RegExp(`^\\.engines/\\.releases/${line('ENGINE_PLUGIN_REVISION')}-[^/]+/scripts/engine-template-\\d+-\\d+\\.yml$`));
 // The install's own layout, so the template's mounts are right in it: ./engine-… beside it, and the plugin's package.
 const plugin=join(folder,'.engines/.gtmworks-plugin');
 assert.equal(statedRevision(readFileSync(join(plugin,'plugin.yaml'),'utf8')),envRevision(dir));
 for(const path of [plugin,join(plugin,'dashboard')]) assert.equal(statSync(path).mode&0o777,0o755,'the Engine\'s user reads it');
 const held=statSync(join(plugin,'marks.py')).ino;
 // The same release again: the same folder, not written.
 run(dir,'write_engine_env second key-2 volume-2 network-2');
 assert.equal(line('ENGINE_TEMPLATE','second'),template);
 assert.equal(statSync(join(plugin,'marks.py')).ino,held);
 // The next release, put in place while both still run this one.
 appendFileSync(join(dir,'lib/engine/gtmworks-plugin/marks.py'),'\n# the next release\n');
 run(dir,'agents_release');
 assert.doesNotMatch(readFileSync(join(plugin,'marks.py'),'utf8'),/the next release/);
 assert.equal(line('ENGINE_TEMPLATE'),template);
 // A template that changes nothing the Engine mounts keeps the folder, and is a file of its own there.
 writeFileSync(join(dir,'scripts/engine-template.yml'),'services: {} # another\n');
 run(dir,'write_plugin_revisions');
 const next=line('ENGINE_TEMPLATE');
 writeFileSync(join(dir,'scripts/engine-template.yml'),'services: {} # a third\n');
 run(dir,'write_plugin_revisions');
 assert.equal(join(line('ENGINE_TEMPLATE'),'..'),join(next,'..'));
 assert.notEqual(line('ENGINE_TEMPLATE'),next);
 // A copy that a stopped run left half made is never taken for the release.
 mkdirSync(join(dir,'.engines/.releases/.staged/scripts'),{recursive:true});
 writeFileSync(join(dir,'.engines/.releases/.staged/scripts/half'),'');
 appendFileSync(join(dir,'lib/engine/gtmworks-plugin/marks.py'),'\n# and the one after\n');
 run(dir,'write_plugin_revisions');
 assert.equal(existsSync(join(dir,line('ENGINE_TEMPLATE'),'../half')),false);
});
