import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { earlierPlugins, example, judge, pluginRoutes, withoutRoute } from '../scripts/plugin-before.mjs';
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

// What a release names, from the real script over a throwaway repository of a few builds.
test('a release names its own plugin and the ones before it, and none from before a change that says it cannot work with them',t=>{
 const dir=mkdtempSync(join(tmpdir(),'plugin-revisions-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(/** @type {string[]} */ ...args)=>execFileSync('git',['-c','user.name=ci','-c','user.email=ci@example.invalid',...args],{cwd:dir,encoding:'utf8'}).trim();
 const commit=()=>{ git('add','.'); git('commit','-q','-m','build'); };
 git('init','-q','-b','main');
 for(const part of ['scripts/plugin-before.mjs','lib/engine/plugin-package.mjs']) { mkdirSync(join(dir,part,'..'),{recursive:true}); cpSync(part,join(dir,part)); }
 symlinkSync(resolve('node_modules'),join(dir,'node_modules')); writeFileSync(join(dir,'.gitignore'),'node_modules\n');
 const plugin=join(dir,'lib/engine/gtmworks-plugin'); mkdirSync(plugin,{recursive:true});
 writeFileSync(join(plugin,'plugin.yaml'),'description: "The plugin."\n'); writeFileSync(join(plugin,'lines.py'),'one\n'); commit();
 const builds=(base='HEAD^1')=>execFileSync(process.execPath,['scripts/plugin-before.mjs','builds',base],{cwd:dir,encoding:'utf8'}).trim().split('\n').map(line=>line.split(' '));
 const named=()=>builds().map(([revision])=>revision);
 writeFileSync(join(dir,'app.txt'),'a change of the pages alone'); commit();
 const [first,...none]=named(); assert.match(first,/^[0-9a-f]{12}$/); assert.deepEqual(none,[],'one plugin, named once');
 writeFileSync(join(plugin,'lines.py'),'two\n'); commit();
 const both=named(); assert.equal(both.length,2); assert.equal(both[1],first,'its own first, then the one before');
 // Three builds in a row, each with another plugin (#4544): an install that skipped the second still runs the first's.
 writeFileSync(join(plugin,'lines.py'),'two and a half\n'); commit();
 const three=builds(); assert.deepEqual(three.slice(1).map(([revision])=>revision),both,'the newest first');
 assert.deepEqual(three.map(([,held])=>held),['HEAD','HEAD~1','HEAD~2'].map(at=>git('rev-parse',at)),'each with the newest commit that holds it, for its proof');
 // A build of the pages alone names what an install may still run, and one plugin put back is named once.
 writeFileSync(join(dir,'app.txt'),'another'); commit(); assert.deepEqual(named(),three.map(([revision])=>revision));
 writeFileSync(join(plugin,'lines.py'),'two\n'); commit(); assert.deepEqual(named(),[both[0],three[0][0],first]);
 for(const text of ['a','b','c']) { writeFileSync(join(plugin,'lines.py'),text); commit(); }
 assert.equal(named().length,earlierPlugins+1,'a fixed number of them');
 // A statement already there says nothing of a later change; one the change adds does.
 mkdirSync(join(dir,'lib/engine/plugin-breaks')); writeFileSync(join(dir,'lib/engine/plugin-breaks/1.json'),'{"issue":1,"why":"It cannot."}'); writeFileSync(join(plugin,'lines.py'),'three\n'); commit();
 assert.equal(named().length,1,'the change says it cannot work with the plugins before it');
 writeFileSync(join(plugin,'lines.py'),'four\n'); commit();
 assert.equal(named().length,2,'an earlier change\'s statement is not this one\'s, and ends what is named at that change');
});

test('each statement in plugin-breaks says its issue and why',()=>{
 const files=execFileSync('git',['ls-files','lib/engine/plugin-breaks'],{encoding:'utf8'}).trim().split('\n').filter(name=>name.endsWith('.json'));
 for(const file of files) { const said=JSON.parse(readFileSync(file,'utf8')); assert.equal(`${said.issue}.json`,file.split('/').at(-1)); assert.ok(typeof said.why==='string'&&said.why.length>20,file); }
});

// The release proves it against the main build an install runs until then, and writes what it proved into its image.
test('a release proves its app with each plugin before its own, leaves out one it does not work with, and carries the revisions it names',()=>{
 const workflow=/** @type {any} */(load(readFileSync('.github/workflows/release.yml','utf8')));
 const job=workflow.jobs['plugin-proven']; const step=job.steps.find((/** @type {any} */ one)=>one.id==='revisions');
 assert.equal(step.env.BEFORE,'${{ needs.provenance.outputs.before }}');
 assert.match(workflow.jobs.provenance.steps.find((/** @type {any} */ one)=>one.id==='provenance').run,/tag=main release= addon= before=\$published/);
 // Run with stand-ins: what is named when the proof passes, when it fails, and when there is one plugin.
 const dir=mkdtempSync(join(tmpdir(),'plugin-proven-'));
 try {
  mkdirSync(join(dir,'bin')); writeFileSync(join(dir,'ci.sh'),'#!/bin/sh\necho "$*" >> asked\necho "the proof with $2"\ncase " $WORKS " in *" $2 "*) exit 0;; esac; exit 1\n',{mode:0o755});
  for(const [name,text] of [['node','#!/bin/sh\necho "$*" >> asked\nprintf "%b\\n" "$NAMED"\n'],['npm','#!/bin/sh\n']]) writeFileSync(join(dir,'bin',name),text,{mode:0o755});
  const ran=(/** @type {Record<string,string>} */ env)=>{ rmSync(join(dir,'asked'),{force:true}); rmSync(join(dir,'out'),{force:true});
   const said=execFileSync('bash',['-e','-c',step.run],{cwd:dir,encoding:'utf8',stdio:'pipe',env:{PATH:`${join(dir,'bin')}:${process.env.PATH}`,GITHUB_OUTPUT:join(dir,'out'),...env}});
   return {named:readFileSync(join(dir,'out'),'utf8').trim(),asked:readFileSync(join(dir,'asked'),'utf8').trim().split('\n').sort(),said}; };
  const [a,b,c]=['a','b','c'].map(one=>one.repeat(12)); const NAMED=`${a} third\\n${b} second\\n${c} first`;
  const all=ran({BEFORE:'second',NAMED,WORKS:'first second'});
  assert.deepEqual([all.named,all.asked],[`revisions=${a} ${b} ${c}`,['plugin-before first','plugin-before second','scripts/plugin-before.mjs builds second']],'each is proven on its own');
  assert.match(all.said,/the proof with second\n[^]*the proof with first\n/);
  // #4544: the first build's plugin does not work with the third. It is left out alone, tried twice, and the release goes on.
  const some=ran({BEFORE:'second',NAMED,WORKS:'second'});
  assert.equal(some.named,`revisions=${a} ${b}`); assert.equal(some.asked.filter(line=>line==='plugin-before first').length,2);
  assert.match(some.said,new RegExp(`::warning::This app does not work with the plugin of first: its revision, ${c}, is not named`));
  assert.equal(ran({BEFORE:'second',NAMED,WORKS:'first'}).named,`revisions=${a} ${c}`,'nor does one that fails take an older one with it');
  assert.equal(ran({BEFORE:'second',NAMED,WORKS:''}).named,`revisions=${a}`);
  const one=ran({BEFORE:'',NAMED:`${a} third`,WORKS:''});
  assert.deepEqual([one.named,one.asked],[`revisions=${a}`,['scripts/plugin-before.mjs builds HEAD^1']],'one plugin: nothing to prove');
  assert.throws(()=>ran({BEFORE:'second',NAMED:'none',WORKS:''}),/not a plugin revision/);
 } finally { rmSync(dir,{recursive:true,force:true}); }
 assert.match(readFileSync('Dockerfile','utf8'),/ARG GTMWORKS_PLUGIN_REVISIONS=\nRUN if \[ -n "\$GTMWORKS_PLUGIN_REVISIONS" \]; then printf '%s\\n' \$GTMWORKS_PLUGIN_REVISIONS > \.\/release-source\/plugin-revisions; fi/);
});
