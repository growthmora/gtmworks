import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// #2568: a cloud session ended its turn with pushed work and no ready pull request. The Stop hook
// (scripts/cloud-stop-hook.mjs) blocks that stop once for each state of the branch (#5098); it passes whenever it cannot
// read the state.
const root=process.cwd();
const script=join(root,'scripts/cloud-stop-hook.mjs');
const BLOCK_REASON=/Closes #<n>.*ready for review.*auto-merge is armed/;

// A repo of its own on branch `feature` with `ahead` commits that origin/main lacks, and a stand-in `gh` that answers
// the pull-request list from pulls.json, a pull request's timeline from timeline.json and the head's `check` runs from
// checks.json, or fails when `gh-fails` exists.
// A timeline page n is timeline-<n>.json when it exists, else timeline-every.json when that exists (a timeline with no
// end), else timeline.json for the first page and an empty list after it; `gh-sleep` holds the seconds each call takes.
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
[[ -f "${dir}/gh-sleep" ]] && sleep "$(cat "${dir}/gh-sleep")"
case "$*" in
 *timeline*)
  call="$*"; page=\${call##*page=}; page=\${page%%[!0-9]*}
  if [[ -f "${dir}/timeline-$page.json" ]]; then cat "${dir}/timeline-$page.json"
  elif [[ -f "${dir}/timeline-every.json" ]]; then cat "${dir}/timeline-every.json"
  elif [[ "$page" == 1 ]]; then cat "${dir}/timeline.json"
  else echo '[]'; fi ;;
 *check-runs*) cat "${dir}/checks.json" ;;
 *pulls*) cat "${dir}/pulls.json" ;;
 *) exit 1 ;;
esac
`);
 chmodSync(join(dir,'bin/gh'),0o755);
 writeFileSync(join(dir,'pulls.json'),'[]'); writeFileSync(join(dir,'timeline.json'),'[]');
 writeFileSync(join(dir,'checks.json'),'{"check_runs":[]}');
 const set=(file,value)=>writeFileSync(join(dir,file),JSON.stringify(value));
 const pull=(fields)=>set('pulls.json',[{number:7,state:'open',draft:false,auto_merge:null,merged_at:null,head:{sha:git('rev-parse','HEAD').trim()},...fields}]);
 const run=(input={},env={})=>{
  const result=spawnSync(process.execPath,[script],{cwd:dir,encoding:'utf8',input:JSON.stringify(input),
   env:{PATH:`${join(dir,'bin')}:/usr/bin:/bin:/usr/local/bin`,HOME:dir,CLAUDE_CODE_REMOTE:'true',...env}});
  assert.equal(result.status,0,result.stderr);
  return result.stdout.trim()?JSON.parse(result.stdout):null;
 };
 const check=(...conclusions)=>set('checks.json',{check_runs:conclusions.map((conclusion,i)=>({id:i+1,name:'check',conclusion})).reverse()});
 const commit=(name)=>{ writeFileSync(join(dir,name),name); git('add',name); git('commit','-q','-m',name); };
 return {dir,git,set,pull,check,commit,run,done:()=>rmSync(dir,{recursive:true,force:true,maxRetries:5})};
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

test('a later stop with the same head, pull request and `check` passes; a new commit blocks again (#5098)',()=>{
 const s=session();
 try {
  s.pull({draft:true}); s.check(null);
  assert.equal(s.run({stop_hook_active:false}).decision,'block');
  passes(s.run({stop_hook_active:false}));
  passes(s.run({stop_hook_active:false}));
  assert.match(readFileSync(join(s.dir,'.git/cloud-stop-hook'),'utf8'),new RegExp(s.git('rev-parse','HEAD').trim()),'the record is inside .git');
  s.commit('later.txt'); s.pull({draft:true});
  assert.equal(s.run({stop_hook_active:false}).decision,'block');
  passes(s.run({stop_hook_active:false}));
 } finally { s.done(); }
});

test('a `check` that turned successful blocks again while the pull request is a draft or unarmed (#5098)',()=>{
 for(const fields of [{draft:true},{}]) {
  const s=session();
  try {
   s.pull(fields); s.check(null);
   assert.equal(s.run().decision,'block');
   passes(s.run());
   s.check('success');
   assert.equal(s.run().decision,'block');
   passes(s.run());
  } finally { s.done(); }
 }
});

test('the newest `check` run of the head is its result, and a state already blocked passes when it comes back (#5098)',()=>{
 const s=session();
 try {
  s.pull({draft:true}); s.check('failure');
  assert.equal(s.run().decision,'block');
  s.check('failure','success');
  assert.equal(s.run().decision,'block','the newer run changed the result');
  s.check('failure','success','failure');
  passes(s.run());
 } finally { s.done(); }
});

test('a pull request that left the merge queue a second time blocks again (#5098)',()=>{
 const s=session();
 try {
  s.pull({});
  s.set('timeline.json',[{id:1,event:'added_to_merge_queue'},{id:2,event:'removed_from_merge_queue'}]);
  assert.equal(s.run().decision,'block');
  passes(s.run());
  s.set('timeline.json',[{id:2,event:'removed_from_merge_queue'},{id:3,event:'added_to_merge_queue'},{id:4,event:'removed_from_merge_queue'}]);
  assert.equal(s.run().decision,'block');
 } finally { s.done(); }
});

test('a `check` the hook cannot read counts as waiting: it blocks once, and a success read later blocks again (#5098)',()=>{
 const s=session();
 try {
  s.pull({draft:true}); writeFileSync(join(s.dir,'checks.json'),'not json');
  assert.equal(s.run().decision,'block');
  passes(s.run());
  s.check(null);
  passes(s.run());
  s.check('success');
  assert.equal(s.run().decision,'block');
 } finally { s.done(); }
});

test('a record that cannot be read or written leaves the stop blocked every time (#5098)',()=>{
 const s=session();
 try {
  // A folder in the record's place fails both the read and the write, as root too.
  mkdirSync(join(s.dir,'.git/cloud-stop-hook'));
  for(let i=0;i<2;i++) assert.equal(s.run({stop_hook_active:false}).decision,'block');
 } finally { s.done(); }
});

test('a timeline of more than 1000 events is read to its last page: a removal there blocks, a queue addition there passes (#2577)',()=>{
 const s=session();
 try {
  s.pull({});
  const filler=Array.from({length:100},()=>({event:'commented'}));
  // Twelve pages: the queue addition early on the first, the removal on the twelfth, past the old ten-page stop.
  s.set('timeline-1.json',[{event:'added_to_merge_queue'},...filler.slice(1)]);
  for(let page=2;page<=11;page++) s.set(`timeline-${page}.json`,filler);
  s.set('timeline-12.json',[{event:'commented'},{event:'removed_from_merge_queue'}]);
  assert.equal(s.run().decision,'block');
  assert.match(readFileSync(join(s.dir,'gh.log'),'utf8'),/page=12\b/,'the last page was read');
  s.set('timeline-12.json',[{event:'removed_from_merge_queue'},{event:'added_to_merge_queue'}]);
  passes(s.run());
 } finally { s.done(); }
});

test('a timeline the time budget cannot finish reading passes the stop, never taking the pages read for the whole (#2577)',()=>{
 const s=session();
 try {
  s.pull({});
  // Every page full and ending outside the queue, with no last page: a partial read would block.
  s.set('timeline-every.json',[...Array.from({length:99},()=>({event:'commented'})),{event:'removed_from_merge_queue'}]);
  writeFileSync(join(s.dir,'gh-sleep'),'0.2');
  const started=Date.now();
  passes(s.run({},{CLOUD_STOP_HOOK_BUDGET_MS:'1500'}));
  assert.ok(Date.now()-started<10000,'the hook stops at its budget');
  assert.ok(readFileSync(join(s.dir,'gh.log'),'utf8').split('\n').filter(line=>line.includes('timeline')).length>1,'more than one page was read');
 } finally { s.done(); }
});

test('a pull-request answer that is not JSON passes the stop, with gh and origin/main in place (#2577)',()=>{
 const s=session();
 try {
  assert.equal(s.run().decision,'block','with a readable answer the same branch blocks');
  writeFileSync(join(s.dir,'pulls.json'),'not json');
  passes(s.run());
  // JSON that is not a list is not an answer the hook can read either.
  s.set('pulls.json','not a list');
  passes(s.run());
 } finally { s.done(); }
});

test('gh failing or missing passes the stop',()=>{
 const s=session();
 try {
  writeFileSync(join(s.dir,'gh-fails'),'');
  passes(s.run());
  rmSync(join(s.dir,'bin/gh')); rmSync(join(s.dir,'gh-fails'));
  passes(s.run());
 } finally { s.done(); }
});

test('no origin/main passes the stop, with gh answering (#2577)',()=>{
 const s=session();
 try {
  s.git('update-ref','-d','refs/remotes/origin/main');
  passes(s.run());
 } finally { s.done(); }
});

test('no input passes the stop',()=>{
 const s=session();
 try {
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
});

test('AGENTS.md names the Stop hook where it says a session opens one pull request',()=>{
 const agents=readFileSync(join(root,'AGENTS.md'),'utf8');
 assert.match(agents,/opens one pull request[^\n]*`scripts\/cloud-stop-hook\.mjs`/);
});
