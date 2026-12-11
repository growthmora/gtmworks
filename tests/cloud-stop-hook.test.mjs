import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// #2568: a cloud session ended its turn with pushed work and no ready pull request. The Stop hook
// (scripts/cloud-stop-hook.mjs) blocks that stop once; it passes whenever it cannot read the state.
const root=process.cwd();
const script=join(root,'scripts/cloud-stop-hook.mjs');
const BLOCK_REASON=/Closes #<n>.*ready for review.*auto-merge is armed/;

// A repo of its own on branch `feature` with `ahead` commits that origin/main lacks, and a stand-in `gh` that answers
// the pull-request list from pulls.json and a pull request's timeline from timeline.json, or fails when `gh-fails` exists.
function session({ahead=1,branch='feature'}={}) {
 const dir=mkdtempSync(join(tmpdir(),'cloud-stop-hook-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']});
 git('init','-q','-b','main'); git('config','user.email','t@example.com'); git('config','user.name','t');
 writeFileSync(join(dir,'a.txt'),'a'); git('add','.'); git('commit','-q','-m','base');
 git('update-ref','refs/remotes/origin/main','HEAD');
 git('checkout','-q','-b',branch);
 for(let i=0;i<ahead;i++) { writeFileSync(join(dir,`f${i}.txt`),String(i)); git('add','.'); git('commit','-q','-m',`work ${i}`); }
 mkdirSync(join(dir,'bin'));
 writeFileSync(join(dir,'bin/gh'),`#!/usr/bin/env bash
[[ -f "${dir}/gh-fails" ]] && exit 1
echo "gh $*" >> "${dir}/gh.log"
case "$*" in
 *timeline*) cat "${dir}/timeline.json" ;;
 *pulls*) cat "${dir}/pulls.json" ;;
 *) exit 1 ;;
esac
`);
 chmodSync(join(dir,'bin/gh'),0o755);
 writeFileSync(join(dir,'pulls.json'),'[]'); writeFileSync(join(dir,'timeline.json'),'[]');
 const set=(file,value)=>writeFileSync(join(dir,file),JSON.stringify(value));
 const pull=(fields)=>set('pulls.json',[{number:7,state:'open',draft:false,auto_merge:null,merged_at:null,head:{sha:git('rev-parse','HEAD').trim()},...fields}]);
 const run=(input={},env={})=>{
  const result=spawnSync(process.execPath,[script],{cwd:dir,encoding:'utf8',input:JSON.stringify(input),
   env:{PATH:`${join(dir,'bin')}:/usr/bin:/bin:/usr/local/bin`,HOME:dir,CLAUDE_CODE_REMOTE:'true',...env}});
  assert.equal(result.status,0,result.stderr);
  return result.stdout.trim()?JSON.parse(result.stdout):null;
 };
 return {dir,git,set,pull,run,done:()=>rmSync(dir,{recursive:true,force:true,maxRetries:5})};
}
const passes=(out)=>assert.equal(out,null);

test('no commits ahead of origin/main, or on main itself: the stop passes without asking GitHub',()=>{
 const s=session({ahead:0});
 try {
  passes(s.run());
  assert.throws(()=>readFileSync(join(s.dir,'gh.log')),'gh was not called');
  s.git('checkout','-q','main'); s.git('commit','-q','--allow-empty','-m','x');
  passes(s.run());
 } finally { s.done(); }
});

test('commits ahead and no pull request: the stop is blocked with the reason',()=>{
 const s=session();
 try {
  const out=s.run();
  assert.equal(out.decision,'block');
  assert.match(out.reason,BLOCK_REASON);
  assert.match(out.reason,/AGENTS\.md and docs\/agents\/pull-requests\.md/);
  assert.match(out.reason,/name the running proof or check/);
  // A closed, unmerged pull request is no pull request.
  s.pull({state:'closed'});
  assert.equal(s.run().decision,'block');
 } finally { s.done(); }
});

test('a draft pull request blocks the stop, even with auto-merge armed',()=>{
 const s=session();
 try {
  s.pull({draft:true});
  assert.equal(s.run().decision,'block');
  s.pull({draft:true,auto_merge:{merge_method:'squash'}});
  assert.equal(s.run().decision,'block');
 } finally { s.done(); }
});

test('a ready pull request with neither auto-merge nor a queue entry blocks the stop',()=>{
 const s=session();
 try {
  s.pull({});
  assert.equal(s.run().decision,'block');
  // It was queued and left the queue: the newest queue event decides.
  s.set('timeline.json',[{event:'added_to_merge_queue'},{event:'removed_from_merge_queue'}]);
  assert.equal(s.run().decision,'block');
 } finally { s.done(); }
});

test('a ready pull request with auto-merge armed passes',()=>{
 const s=session();
 try {
  s.pull({auto_merge:{merge_method:'squash'}});
  passes(s.run());
 } finally { s.done(); }
});

test('a ready pull request in the merge queue passes',()=>{
 const s=session();
 try {
  s.pull({});
  s.set('timeline.json',[{event:'auto_merge_enabled'},{event:'removed_from_merge_queue'},{event:'added_to_merge_queue'}]);
  passes(s.run());
 } finally { s.done(); }
});

test('a branch squash-merged at its current head passes; one with newer commits does not',()=>{
 const s=session();
 try {
  s.pull({state:'closed',merged_at:'2026-12-11T10:00:00Z'});
  passes(s.run());
  writeFileSync(join(s.dir,'later.txt'),'x'); s.git('add','.'); s.git('commit','-q','-m','later');
  assert.equal(s.run().decision,'block');
 } finally { s.done(); }
});

test('a stop the hook already blocked (stop_hook_active) passes, so it blocks at most once',()=>{
 const s=session();
 try {
  assert.equal(s.run({stop_hook_active:false}).decision,'block');
  passes(s.run({stop_hook_active:true}));
 } finally { s.done(); }
});

test('when the state cannot be read, the stop passes: gh failing, gh missing, no origin/main, no input',()=>{
 const s=session();
 try {
  writeFileSync(join(s.dir,'gh-fails'),'');
  passes(s.run());
  rmSync(join(s.dir,'bin/gh')); rmSync(join(s.dir,'gh-fails'));
  passes(s.run());
  s.set('pulls.json','not json');
  s.git('update-ref','-d','refs/remotes/origin/main');
  passes(s.run());
  const bare=spawnSync(process.execPath,[script],{cwd:s.dir,encoding:'utf8',input:'',env:{PATH:'/usr/bin:/bin',HOME:s.dir,CLAUDE_CODE_REMOTE:'true'}});
  assert.equal(bare.status,0); assert.equal(bare.stdout,'');
 } finally { s.done(); }
});

test('outside a cloud session the hook never blocks',()=>{
 const s=session();
 try {
  for(const value of ['','false']) passes(s.run({},{CLAUDE_CODE_REMOTE:value}));
 } finally { s.done(); }
});

test('the repo settings run the script at every stop, beside the SessionStart hook',()=>{
 const settings=JSON.parse(readFileSync(join(root,'.claude/settings.json'),'utf8'));
 assert.deepEqual(settings.hooks.Stop.flatMap(entry=>entry.hooks).map(hook=>hook.command),['node "$CLAUDE_PROJECT_DIR/scripts/cloud-stop-hook.mjs"']);
 assert.ok(settings.hooks.SessionStart,'the SessionStart hook stays');
});

test('AGENTS.md names the Stop hook where it says a session opens one pull request',()=>{
 const agents=readFileSync(join(root,'AGENTS.md'),'utf8');
 assert.match(agents,/opens one pull request[^\n]*`scripts\/cloud-stop-hook\.mjs`/);
});
