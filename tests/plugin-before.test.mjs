import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { example, judge, lost, pluginRoutes, withoutRoute } from '../scripts/plugin-before.mjs';
import { partPaths, saysOlder, steps } from '../scripts/plugin-walk.mjs';
import { readPath } from '../lib/engine/read-paths.mjs';

// #4491: the check that runs the app with the plugin of the main build before a change (scripts/plugin-before.mjs). The
// walk itself runs on the pinned Engine, in CI's `plugin-before` job; here is what it judges and what it must cover.
// What a release is proven with is tests/plugins-proven.test.mjs's.
const ok={ok:true,older:false,said:''}, needsNewer={ok:false,older:true,said:'{"state":"older"}'}, failed={ok:false,older:false,said:'{"state":"unreachable"}'};

test('what worked and no longer does fails, and a new capability passes only when it says that it needs the newer version',()=>{
 assert.deepEqual(judge({edit:ok},{edit:ok}),{broken:[],newer:[]});
 // The controlled example of the ticket: the app now asks a route the plugin before it lacks, with no fallback.
 assert.deepEqual(judge({edit:ok},{edit:needsNewer}).broken.map(one=>one.step),['edit']);
 assert.deepEqual(judge({edit:ok},{edit:failed}).broken.map(one=>one.step),['edit']);
 assert.deepEqual(judge({edit:ok},{}).broken.map(one=>one.step),['edit'],'a step taken out of the walk hides nothing');
 assert.deepEqual(judge({edit:ok},{edit:ok,states:needsNewer}),{broken:[],newer:['states']});
 assert.deepEqual(judge({edit:ok},{edit:ok,states:failed}).broken.map(one=>one.step),['states'],'an error in place of the line');
 assert.deepEqual(judge({edit:failed},{edit:ok}),{broken:[],newer:[]},'a repair');
});

// #5950: a step came with its route and failed where the route was there; its own pull request saw only `older`.
test('with the app\'s own plugin every step has to work, one that says it needs a newer plugin included',()=>{
 assert.deepEqual(lost({edit:ok}),[]);
 assert.deepEqual(lost({edit:ok,states:failed,figures:needsNewer}).map(one=>one.step),['states','figures']);
});

// The plugin's revision leaves its manifest out, so a change of that alone was taken for none.
test('the app is walked with its own plugin when any file of it changed, its manifest included, and not when none did',t=>{
 const dir=mkdtempSync(join(tmpdir(),'plugin-own-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(/** @type {string[]} */ ...args)=>execFileSync('git',['-c','user.name=ci','-c','user.email=ci@example.invalid',...args],{cwd:dir,encoding:'utf8'}).trim();
 const stack='docs/engine-probes/engine-stack/stack.sh', manifest='lib/engine/gtmworks-plugin/plugin.yaml';
 for(const part of ['scripts/plugin-before.mjs','lib/engine/plugin-package.mjs','lib/engine/gtmworks-plugin','package.json']) { mkdirSync(join(dir,part,'..'),{recursive:true}); cpSync(part,join(dir,part),{recursive:true}); }
 mkdirSync(join(dir,stack,'..'),{recursive:true}); writeFileSync(join(dir,stack),'echo "the stack was started"; exit 3\n');
 git('init','-q','-b','main'); git('add','.'); git('commit','-q','-m','the build before');
 const own=()=>spawnSync('node',['scripts/plugin-before.mjs','own','HEAD'],{cwd:dir,encoding:'utf8'});
 const same=own(); assert.equal(same.status,0,same.stderr); assert.match(same.stdout,/The plugin is the one of/);
 writeFileSync(join(dir,manifest),`${readFileSync(join(dir,manifest),'utf8')}# changed\n`);
 const changed=own(); assert.equal(changed.status,1); assert.match(changed.stderr,/the stack was started/);
});

test('an answer says the plugin is behind in any of its parts',()=>{
 for(const said of [{state:'older'},[{state:'found'},{state:'older'}],{state:'found',older:true},'older']) assert.equal(saysOlder(said),true,JSON.stringify(said));
 for(const said of [{state:'found'},[{state:'missing'}],null,'found',{ok:true}]) assert.equal(saysOlder(said),false,JSON.stringify(said));
});

test('every route of the plugin is taken by a step of the walk, and the controlled example is one of them',()=>{
 const routes=pluginRoutes('lib/engine/gtmworks-plugin');
 const taken=new Set(Object.values(steps).flatMap(step=>step.routes));
 assert.ok(routes.length>40&&routes.includes('POST /gtmworks/work-faults'));
 assert.deepEqual(routes.filter(route=>!taken.has(route)),[],'add a step for it to scripts/plugin-walk.mjs');
 assert.ok(steps[example.step].routes.includes(example.route));
});

// #4585: a read that takes more than a profile was asked with `since=NaN`, seen only on the pull requests after its own.
test('the walk asks for each kind of read a Settings part does with all it takes, and refuses by name one it does not know',()=>{
 const paths=partPaths(readPath,'ag-1');
 assert.deepEqual(Object.keys(readPath).filter(name=>!(name in paths)),['skillContent']);
 assert.equal(paths.routineWeek,'/api/plugins/gtmworks/routine-week?profile=ag-1&since=0');
 assert.throws(()=>partPaths({...readPath,later:(/** @type {string} */ profile,/** @type {number} */ since)=>`/api/later?profile=${profile}&since=${Math.floor(since)}`},'ag-1'),/later.*since=NaN.*scripts\/plugin-walk\.mjs/);
 assert.throws(()=>partPaths({named:(/** @type {string} */ profile,/** @type {string} */ name)=>`/api/named?profile=${profile}&name=${name}`},'ag-1'),/named.*name=undefined/);
});

test('the plugin without a route is the plugin but for that route',t=>{
 const folder=mkdtempSync(join(tmpdir(),'plugin-without-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 cpSync('lib/engine/gtmworks-plugin',folder,{recursive:true}); const file=join(folder,'dashboard/plugin_api.py');
 const before=readFileSync(file,'utf8'); withoutRoute(folder,example.route); const after=readFileSync(file,'utf8');
 assert.equal(before.split('\n').length-after.split('\n').length,1);
 assert.doesNotMatch(after,/@router\.post\("\/card-edits"\)/);
 assert.throws(()=>withoutRoute(folder,example.route),/does not serve/);
});

// Docker Hub cut the stack's own pull of its Node image and the job failed before its walk (#4623, run 51489248680): the
// command brings both images here through the mirror first, so the stack finds them and pulls nothing. The stack that runs
// is the base's, so the images are the ones the base names: here the checkout already names others.
test('the images the stack needs are read through the mirror before the walk, as the build before names them',t=>{
 const dir=mkdtempSync(join(tmpdir(),'plugin-images-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(/** @type {string[]} */ ...args)=>execFileSync('git',['-c','user.name=ci','-c','user.email=ci@example.invalid',...args],{cwd:dir,encoding:'utf8'}).trim();
 const [template,stack]=['scripts/engine-template.yml','docs/engine-probes/engine-stack/stack.sh'];
 for(const part of ['ci.sh','scripts/ci-install-machine.sh',template,stack]) { mkdirSync(join(dir,part,'..'),{recursive:true}); cpSync(part,join(dir,part)); }
 git('init','-q','-b','main'); git('add','.'); git('commit','-q','-m','the build before');
 const base=git('rev-parse','HEAD');
 const engine=/image: (nousresearch\/hermes-agent:\S+)/.exec(readFileSync(template,'utf8'))?.[1], node=/^NODE=(node:\S+)$/m.exec(readFileSync(stack,'utf8'))?.[1];
 assert.ok(engine&&node,'the template and the stack name their images');
 for(const [part,image] of [[template,engine],[stack,node]]) writeFileSync(join(dir,part),readFileSync(join(dir,part),'utf8').replaceAll(image,`${image.split(':')[0]}:later`));
 mkdirSync(join(dir,'bin'));
 writeFileSync(join(dir,'bin/docker'),'#!/bin/sh\ncase "$1" in image) exit 1;; esac\necho "docker $*" >> asked\n',{mode:0o755});
 writeFileSync(join(dir,'bin/node'),'#!/bin/sh\necho "node $*" >> asked\n',{mode:0o755});
 execFileSync(join(dir,'ci.sh'),['plugin-before',base],{cwd:dir,stdio:'pipe',env:{...process.env,PATH:`${join(dir,'bin')}:${process.env.PATH}`}});
 const asked=readFileSync(join(dir,'asked'),'utf8').trim().split('\n');
 assert.deepEqual(asked.filter(line=>!line.startsWith('docker tag ')),[`docker pull -q mirror.gcr.io/${engine}`,`docker pull -q mirror.gcr.io/library/${node}`,`node scripts/plugin-before.mjs prove ${base}`]);
 assert.ok(asked.includes(`docker tag mirror.gcr.io/library/${node} ${node}`),'under the name the stack looks for');
 // The app with its own plugin runs on its own commit's stack (#5950).
 git('commit','-q','-am','this change'); rmSync(join(dir,'asked'));
 execFileSync(join(dir,'ci.sh'),['plugin-own',base],{cwd:dir,stdio:'pipe',env:{...process.env,PATH:`${join(dir,'bin')}:${process.env.PATH}`}});
 assert.deepEqual(readFileSync(join(dir,'asked'),'utf8').trim().split('\n').filter(line=>!line.startsWith('docker tag ')),['docker pull -q mirror.gcr.io/nousresearch/hermes-agent:later','docker pull -q mirror.gcr.io/library/node:later',`node scripts/plugin-before.mjs own ${base}`]);
});

test('each statement in plugin-breaks says its issue and why',()=>{
 const files=execFileSync('git',['ls-files','lib/engine/plugin-breaks'],{encoding:'utf8'}).trim().split('\n').filter(name=>name.endsWith('.json'));
 for(const file of files) { const said=JSON.parse(readFileSync(file,'utf8')); assert.equal(`${said.issue}.json`,file.split('/').at(-1)); assert.ok(typeof said.why==='string'&&said.why.length>20,file); }
});
