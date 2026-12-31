import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { annotation, choose, groups, most, outcome, readRecord } from '../scripts/plugins-proven.mjs';

// #5815: which plugins a release is proven with, which it names, and how the workflow asks. The proof itself is
// tests/plugin-before.test.mjs's.
/** @typedef {import('../scripts/plugins-proven.mjs').Entry} Entry */
const now=Date.parse('2030-01-10T12:00:00Z');
const ago=(/** @type {number} */ hours)=>new Date(now-hours*3600_000).toISOString();
const id=(/** @type {number} */ at)=>at.toString(16).padStart(12,'0');
/** @param {number} at @param {number} hours @param {Entry['state']} [state] @returns {Entry} */
const entry=(at,hours,state='proven')=>({revision:id(at),commit:id(at).padStart(40,'0'),published:ago(hours),state});
const own={revision:id(999),commit:'f'.repeat(40)};
const indexOf=(/** @type {unknown} */ record)=>JSON.stringify({annotations:{[annotation]:typeof record==='string'?record:JSON.stringify(record)}});

test('a release is proven with the plugins of the last 48 hours, the newest first, 24 at most and three at least',()=>{
 const seen=(/** @type {number[]} */ hours)=>choose({own,before:hours.map((at,n)=>entry(n+1,at)),kept:false,now}).slice(1);
 assert.deepEqual(seen([1,20,30,47,49,60]).map(one=>one.revision),[1,2,3,4].map(id),'48 hours, the newest first');
 assert.deepEqual(seen([1,70,80,90]).map(one=>one.revision),[1,2,3].map(id),'three where there are as many');
 assert.equal(seen([70]).length,1);
 const many=seen(Array.from({length:26},(_,n)=>n+1));
 assert.deepEqual([many.filter(one=>one.state==='prove').length,many.slice(most).map(one=>one.state)],[24,['outside','outside']]);
 const plan=choose({own,before:[entry(1,1),{...entry(2,2),revision:own.revision}],kept:false,now});
 assert.deepEqual(plan.map(one=>[one.revision,one.state]),[[own.revision,'own'],[id(1),'prove']],'its own first, and once');
});

test('they are proven in at most eight jobs of three',()=>{
 const asked=(/** @type {number} */ many)=>groups(choose({own,before:Array.from({length:many},(_,n)=>entry(n+1,1)),kept:false,now})).map(one=>one.plugins.split('\n').length);
 assert.deepEqual(asked(30),Array(8).fill(3)); assert.deepEqual(asked(4),[3,1]); assert.deepEqual(asked(0),[]);
});

test('a change that cannot break it takes over the answers of the build before, and proves only what that build did not try',()=>{
 const before=[entry(1,1),entry(2,2,'failed'),entry(3,3,'untried'),entry(4,4,'outside'),entry(5,49)];
 const states=(/** @type {boolean} */ kept)=>choose({own,before,kept,now}).slice(1).map(one=>one.state);
 assert.deepEqual(states(true),['proven','failed','prove','prove'],'none older than 48 hours');
 assert.deepEqual(states(false),['prove','prove','prove','prove']);
});

test('only a proven plugin is named, and the summary and the warnings say what became of each',()=>{
 const plan=choose({own,before:[entry(1,1),entry(2,2,'failed'),entry(3,3,'untried'),entry(4,4,'untried'),entry(5,5,'untried')],kept:true,now});
 const said=outcome(plan,new Map([[id(3),'proven'],[id(4),'failed']]));
 assert.deepEqual(said.revisions,[own.revision,id(1),id(3)]);
 assert.deepEqual(said.record.map(one=>one.state),['own','proven','failed','proven','failed','untried']);
 for(const [at,state] of [[1,'taken over'],[2,'failed, taken over'],[3,'proven now'],[4,'failed'],[5,'failed: its proof did not run']]) assert.ok(said.summary.includes(`| \`${id(Number(at))}\` | ${state} | ${entry(Number(at),0).commit} |`),`${at}`);
 assert.equal(said.warnings.length,3);
 assert.deepEqual(readRecord(indexOf(said.record)),said.record,'the next release reads it back');
 const outside=outcome(choose({own,before:Array.from({length:25},(_,n)=>entry(n+1,1)),kept:true,now}),new Map());
 assert.ok(!outside.revisions.includes(id(25))); assert.match(outside.summary,/outside the limit of 24/);
});

test('a record that is not whole is none',()=>{
 const first={...entry(1,1),state:'own'};
 assert.ok(readRecord(indexOf([first,entry(2,2)])));
 for(const index of ['','{}','not json',indexOf('not json'),indexOf([]),indexOf([entry(1,1)]),indexOf([first,first]),indexOf([first,{...entry(2,2),revision:'x'}]),indexOf([first,{...entry(2,2),commit:'main'}]),
  indexOf([first,{...entry(2,2),published:'today'}]),indexOf([first,{...entry(2,2),state:'fine'}])]) assert.equal(readRecord(index),null,index);
});

// The real script over a throwaway repository, with the record a published image would carry.
test('from the published builds: a commit main never published is not asked for, a statement ends the list, and no record means the last three',t=>{
 const dir=mkdtempSync(join(tmpdir(),'plugins-proven-')); t.after(()=>rmSync(dir,{recursive:true,force:true}));
 const git=(/** @type {string[]} */ ...args)=>execFileSync('git',['-c','user.name=ci','-c','user.email=ci@example.invalid',...args],{cwd:dir,encoding:'utf8'}).trim();
 const put=(/** @type {string} */ file,/** @type {string} */ text)=>{ mkdirSync(dirname(join(dir,file)),{recursive:true}); writeFileSync(join(dir,file),text); git('add','.'); git('commit','-q','-m','build'); return git('rev-parse','HEAD'); };
 git('init','-q','-b','main');
 for(const part of ['scripts/plugins-proven.mjs','scripts/plugin-before.mjs','scripts/ci-areas.mjs','scripts/browser-shards.mjs','lib/engine/plugin-package.mjs']) { mkdirSync(dirname(join(dir,part)),{recursive:true}); cpSync(part,join(dir,part)); }
 // What ci-areas.mjs reads beside itself is not this test's.
 for(const folder of ['node_modules','tests']) symlinkSync(resolve(folder),join(dir,folder)); writeFileSync(join(dir,'.gitignore'),'node_modules\ntests\n');
 const lines='lib/engine/gtmworks-plugin/lines.py';
 put('lib/engine/gtmworks-plugin/plugin.yaml','description: "The plugin."\n');
 const asked=(index='',base='HEAD^1')=>{ const out=execFileSync(process.execPath,['scripts/plugins-proven.mjs','choose',base],{cwd:dir,encoding:'utf8',input:index,stdio:'pipe'});
  return /** @type {Entry[]} */(JSON.parse(/^plan=(.*)$/m.exec(out)?.[1]??'')); };
 const commits=['one','two','three','four','five'].map(text=>put(lines,text));
 const recent=(/** @type {number} */ minutes)=>new Date(Date.now()-minutes*60_000).toISOString();
 // No record: this commit's own, then the last three of main's history, all proven afresh.
 const bare=asked();
 assert.deepEqual(bare.map(one=>[one.commit,one.state]),[[commits[4],'own'],...[3,2,1].map(at=>[commits[at],'prove'])]);
 // A record: `three` was never published, so it is not there; `one` is, though it is older than the last three.
 const revision=Object.fromEntries(bare.map(one=>[one.commit,one.revision])); revision[commits[0]]=id(1);
 const record=[{commit:commits[3],state:'own'},{commit:commits[1],state:'proven'},{commit:commits[0],state:'failed'}].map((one,at)=>({...one,revision:revision[one.commit],published:recent(at*30)}));
 assert.deepEqual(asked(indexOf(record)).slice(1).map(one=>[one.commit,one.state]),[3,1,0].map(at=>[commits[at],'prove']),'the plugin changed, so all are proven again');
 // The next build changes the pages alone: what the build before was proven with stands.
 const after=[{commit:commits[4],state:'own',revision:bare[0].revision,published:recent(0)},...record.map(one=>one.state==='own'?{...one,state:'proven'}:one)];
 const pages=put('app/page.tsx','a page');
 assert.deepEqual(asked(indexOf(after)).map(one=>[one.commit,one.state]),[[pages,'own'],[commits[3],'proven'],[commits[1],'proven'],[commits[0],'failed']]);
 // A record of a build that is not before this one (a tag of an older commit) lends no answer.
 const foreign=[{...after[0],commit:'e'.repeat(40)},...after.slice(1)];
 assert.deepEqual([...new Set(asked(indexOf(foreign)).slice(1).map(one=>one.state))],['prove']);
 assert.deepEqual(asked(indexOf(foreign.slice(0,2))).map(one=>one.commit),asked().map(one=>one.commit),'too little of it is left: the last three');
 // A statement ends the list where it stands, with a record and without.
 put('lib/engine/plugin-breaks/1.json','{"issue":1,"why":"It cannot."}');
 for(const index of ['',indexOf(after)]) assert.deepEqual(asked(index).map(one=>one.state),['own'],'its own is always named');
 const later=put(lines,'six');
 for(const index of ['',indexOf([{...after[0],commit:git('rev-parse','HEAD^1')},...after.slice(1)])]) assert.deepEqual(asked(index).map(one=>one.commit),[later,git('rev-parse','HEAD^1')]);
});

const workflow=/** @type {any} */(load(readFileSync('.github/workflows/release.yml','utf8')));
const step=(/** @type {string} */ job,/** @type {RegExp} */ run)=>workflow.jobs[job].steps.find((/** @type {any} */ one)=>run.test(one.run??''));

test('a release goes on without a plugin whose proof fails, hangs or never starts',()=>{
 const job=workflow.jobs['plugin-proof'];
 assert.deepEqual([job['continue-on-error'],job.strategy['fail-fast']],[true,false]);
 assert.equal(job.steps.find((/** @type {any} */ one)=>one.uses?.startsWith('actions/upload-artifact@')).if,'${{ always() }}','what was proven before a runner was cut off counts');
 const dir=mkdtempSync(join(tmpdir(),'plugin-proof-'));
 try {
  writeFileSync(join(dir,'ci.sh'),'#!/bin/sh\necho "$2" >> asked\ncase " $WORKS " in *" $2 "*) exit 0;; esac; exit 1\n',{mode:0o755});
  const [a,b,c]=[1,2,3].map(at=>entry(at,1,'untried'));
  const run=step('plugin-proof',/ci\.sh plugin-before/);
  assert.match(run.run,/timeout 300 /);
  execFileSync('bash',['-e','-c',run.run],{cwd:dir,stdio:'pipe',env:{...process.env,RUNNER_TEMP:dir,AT:'1',WORKS:b.commit,PLUGINS:[a,b].map(one=>`${one.revision} ${one.commit}`).join('\n')}});
  assert.deepEqual(readFileSync(join(dir,'asked'),'utf8').trim().split('\n'),[a.commit,a.commit,b.commit],'a failure is tried once more, and takes no other with it');
  // The third plugin's job never started: it left no answer.
  const named=(/** @type {string} */ temp)=>execFileSync('bash',['-e','-c',step('plugin-proven',/plugins-proven\.mjs name/).run],{encoding:'utf8',stdio:'pipe',env:{...process.env,RUNNER_TEMP:temp,GITHUB_OUTPUT:join(dir,'out'),GITHUB_STEP_SUMMARY:join(dir,'summary'),PLAN:JSON.stringify(choose({own,before:[a,b,c],kept:false,now}))}});
  assert.match(named(dir),new RegExp(`^revisions=${own.revision} ${b.revision}$`,'m'));
  assert.match(readFileSync(join(dir,'summary'),'utf8'),/proven now[^]*did not run/);
  assert.match(named(join(dir,'none')),new RegExp(`^revisions=${own.revision}$`,'m'),'nor does it wait for any');
 } finally { rmSync(dir,{recursive:true,force:true}); }
});

test('the release reads the record off the published main image and writes the next one on its own, and the image names the plugins one to a line',()=>{
 const choice=step('plugin-choice',/plugins-proven\.mjs choose/);
 assert.equal(choice.env.BEFORE,'${{ needs.provenance.outputs.before }}');
 assert.match(choice.run,/imagetools inspect --raw "\$IMAGE:main"/);
 // One answer the registry did not give would cost the record of two days: it is asked again before the fallback.
 const asking=mkdtempSync(join(tmpdir(),'plugin-choice-'));
 try {
  mkdirSync(join(asking,'bin'));
  for(const [file,text] of [['docker','echo x >> asked; [ "$(wc -l < asked)" -ge "$GIVEN" ] && echo "the index"'],['node','cat > read'],['sleep','exit 0']]) writeFileSync(join(asking,'bin',file),`#!/bin/sh\n${text}\n`,{mode:0o755});
  const read=(/** @type {string} */ given)=>{ rmSync(join(asking,'asked'),{force:true}); execFileSync('bash',['-e','-c',choice.run],{cwd:asking,stdio:'pipe',env:{...process.env,PATH:`${join(asking,'bin')}:${process.env.PATH}`,GITHUB_OUTPUT:join(asking,'out'),IMAGE:'image',BEFORE:'',GIVEN:given}}); return readFileSync(join(asking,'read'),'utf8').trim(); };
  assert.deepEqual([read('3'),read('9')],['the index','']);
 } finally { rmSync(asking,{recursive:true,force:true}); }
 const joined=step('image',/imagetools create/);
 assert.equal(joined.env.PLUGINS,'${{ needs.plugin-proven.outputs.record }}');
 assert.ok(joined.run.includes(`--annotation "index:${annotation}=$plugins"`));
 // An updater of any earlier release reads the list as it always was.
 const dir=mkdtempSync(join(tmpdir(),'plugin-list-'));
 try {
  mkdirSync(join(dir,'release-source'));
  const write=/^ARG GTMWORKS_PLUGIN_REVISIONS=\nRUN (if \[ -n "\$GTMWORKS_PLUGIN_REVISIONS" \].*)$/m.exec(readFileSync('Dockerfile','utf8'))?.[1]??'';
  const {revisions}=outcome(choose({own,before:[entry(1,1),entry(2,2)],kept:true,now}),new Map());
  const run=(/** @type {string} */ list)=>execFileSync('sh',['-c',write],{cwd:dir,env:{...process.env,GTMWORKS_PLUGIN_REVISIONS:list}});
  run(''); assert.equal(existsSync(join(dir,'release-source/plugin-revisions')),false);
  run(revisions.join(' ')); assert.equal(readFileSync(join(dir,'release-source/plugin-revisions'),'utf8'),`${own.revision}\n${id(1)}\n${id(2)}\n`);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
