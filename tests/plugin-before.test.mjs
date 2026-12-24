import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { example, judge, pluginRoutes, withoutRoute } from '../scripts/plugin-before.mjs';
import { partPaths, saysOlder, steps } from '../scripts/plugin-walk.mjs';
import { readPath } from '../lib/engine/read-paths.mjs';

// #4491: the check that runs the app with the plugin of the main build before a change (scripts/plugin-before.mjs). The
// walk itself runs on the pinned Engine, in CI's `plugin-before` job; here is what it judges, what it must cover, and what a
// release names from it.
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
});

// What a release names, from the real script over a throwaway repository of two builds.
test('a release names its own plugin and the one before it, and its own alone when the change says it cannot work with it',t=>{
 const dir=mkdtempSync(join(tmpdir(),'plugin-revisions-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(/** @type {string[]} */ ...args)=>execFileSync('git',['-c','user.name=ci','-c','user.email=ci@example.invalid',...args],{cwd:dir,encoding:'utf8'}).trim();
 const commit=()=>{ git('add','.'); git('commit','-q','-m','build'); };
 git('init','-q','-b','main');
 for(const part of ['scripts/plugin-before.mjs','lib/engine/plugin-package.mjs']) { mkdirSync(join(dir,part,'..'),{recursive:true}); cpSync(part,join(dir,part)); }
 symlinkSync(resolve('node_modules'),join(dir,'node_modules')); writeFileSync(join(dir,'.gitignore'),'node_modules\n');
 const plugin=join(dir,'lib/engine/gtmworks-plugin'); mkdirSync(plugin,{recursive:true});
 writeFileSync(join(plugin,'plugin.yaml'),'description: "The plugin."\n'); writeFileSync(join(plugin,'lines.py'),'one\n'); commit();
 const named=()=>execFileSync(process.execPath,['scripts/plugin-before.mjs','revisions','HEAD^1'],{cwd:dir,encoding:'utf8'}).trim().split('\n');
 writeFileSync(join(dir,'app.txt'),'a change of the pages alone'); commit();
 const [first,...none]=named(); assert.match(first,/^[0-9a-f]{12}$/); assert.deepEqual(none,[],'one plugin, named once');
 writeFileSync(join(plugin,'lines.py'),'two\n'); commit();
 const both=named(); assert.equal(both.length,2); assert.equal(both[1],first,'its own first, then the one before');
 // A statement already there says nothing of a later change; one the change adds does.
 mkdirSync(join(dir,'lib/engine/plugin-breaks')); writeFileSync(join(dir,'lib/engine/plugin-breaks/1.json'),'{"issue":1,"why":"It cannot."}'); writeFileSync(join(plugin,'lines.py'),'three\n'); commit();
 assert.equal(named().length,1,'the change says it cannot work with the plugin before it');
 writeFileSync(join(plugin,'lines.py'),'four\n'); commit();
 assert.equal(named().length,2,'an earlier change\'s statement is not this one\'s');
});

test('each statement in plugin-breaks says its issue and why',()=>{
 const files=execFileSync('git',['ls-files','lib/engine/plugin-breaks'],{encoding:'utf8'}).trim().split('\n').filter(name=>name.endsWith('.json'));
 for(const file of files) { const said=JSON.parse(readFileSync(file,'utf8')); assert.equal(`${said.issue}.json`,file.split('/').at(-1)); assert.ok(typeof said.why==='string'&&said.why.length>20,file); }
});

// The release proves it against the main build an install runs until then, and writes what it proved into its image.
test('a release proves its app with the published build\'s plugin and carries the revisions it names',()=>{
 const workflow=/** @type {any} */(load(readFileSync('.github/workflows/release.yml','utf8')));
 const job=workflow.jobs['plugin-proven']; const step=job.steps.find((/** @type {any} */ one)=>one.id==='revisions');
 assert.equal(step.env.BEFORE,'${{ needs.provenance.outputs.before }}');
 assert.match(workflow.jobs.provenance.steps.find((/** @type {any} */ one)=>one.id==='provenance').run,/tag=main release= addon= before=\$published/);
 // Run with stand-ins: what is named when the proof passes, when it fails, and when there is one plugin.
 const dir=mkdtempSync(join(tmpdir(),'plugin-proven-'));
 try {
  mkdirSync(join(dir,'bin')); writeFileSync(join(dir,'ci.sh'),'#!/bin/sh\necho "$*" >> asked\n[ "$PROOF" = passes ]\n',{mode:0o755});
  for(const [name,text] of [['node','#!/bin/sh\necho "$*" >> asked\nprintf "%b\\n" "$NAMED"\n'],['npm','#!/bin/sh\n']]) writeFileSync(join(dir,'bin',name),text,{mode:0o755});
  const ran=(/** @type {Record<string,string>} */ env)=>{ rmSync(join(dir,'asked'),{force:true}); rmSync(join(dir,'out'),{force:true});
   execFileSync('bash',['-e','-c',step.run],{cwd:dir,encoding:'utf8',stdio:'pipe',env:{PATH:`${join(dir,'bin')}:${process.env.PATH}`,GITHUB_OUTPUT:join(dir,'out'),...env}});
   return [readFileSync(join(dir,'out'),'utf8').trim(),readFileSync(join(dir,'asked'),'utf8').trim().split('\n')]; };
  const [a,b]=['a'.repeat(12),'b'.repeat(12)];
  assert.deepEqual(ran({BEFORE:'c0ffee',NAMED:`${a}\\n${b}`,PROOF:'passes'}),[`revisions=${a} ${b}`,['scripts/plugin-before.mjs revisions c0ffee','plugin-before c0ffee']]);
  assert.deepEqual(ran({BEFORE:'',NAMED:a,PROOF:'fails'}),[`revisions=${a}`,['scripts/plugin-before.mjs revisions HEAD^1']],'one plugin: nothing to prove');
  assert.equal(ran({BEFORE:'c0ffee',NAMED:`${a}\\n${b}`,PROOF:'fails'})[0],`revisions=${a}`,'a plugin it does not work with is not named');
 } finally { rmSync(dir,{recursive:true,force:true}); }
 assert.match(readFileSync('Dockerfile','utf8'),/ARG GTMWORKS_PLUGIN_REVISIONS=\nRUN if \[ -n "\$GTMWORKS_PLUGIN_REVISIONS" \]; then printf '%s\\n' \$GTMWORKS_PLUGIN_REVISIONS > \.\/release-source\/plugin-revisions; fi/);
});
