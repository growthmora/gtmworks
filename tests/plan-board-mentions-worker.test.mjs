import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grantHash, keepPlanBoardMentions, mentionInput, mentionSession } from '../lib/plan-board-mentions.mjs';
import { upkeepSchedule } from '../lib/upkeep-schedule.mjs';
import { agentPath, grantOf } from '../lib/plan-board-agent.mjs';

// #1384: the worker's pass over the Agents mentioned on Plan cards (lib/plan-board-mentions.mjs), with its database and
// the Company's Engine stood in. One mention starts one Run, after its grant was kept as a hash and handed to the plugin;
// a started Run is followed until it ends, then the mention is closed and the grant taken back; a mention no longer
// allowed is closed as refused, its grant taken back if it was handed over. tests/plan-board-agent-mentions.spec.ts walks
// the whole with the real worker.
const company='10000000-0000-0000-0000-000000000001';
const row=(over={})=>({id:'b1384000-0000-4000-8000-000000000001',company_id:company,agent_id:'a1',person_id:'p1',board_id:'bd',card_id:'cd',comment_id:'cm',
 session:null,run:null,started_at:null,asked_at:'2026-12-06T00:00:00Z',profile:'ag-x',allowed:true,...over});

/** A database that answers the work list and records each update. */
function dbOf(rows) {
 const updates=[];
 const db={
  rpc:async name=>{ assert.equal(name,'plan_board_mention_work'); return {data:rows,error:null}; },
  from:table=>{
   if(table==='people') return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{name:'Mona'}})})})};
   assert.equal(table,'plan_board_mentions');
   return {update:values=>{
    const filters=[];
    const chain={eq:(column,value)=>{ filters.push(['eq',column,value]); return chain; },is:(column,value)=>{ filters.push(['is',column,value]); updates.push({values,filters}); return Promise.resolve({error:null}); }};
    return chain;
   }};
  },
 };
 return {db,updates};
}
/** A Company's Engine with one profile: what it was asked, and the Run state it answers. */
function engineOf(state='running') {
 const calls=[];
 const on={
  plugin:{grantPlanRun:async asked=>{ calls.push(['grant',asked]); return {state:'granted'}; },endPlanRun:async asked=>{ calls.push(['end',asked]); return {state:'ended'}; }},
  sessions:{send:async asked=>{ calls.push(['send',asked]); return 'run-1'; }},
  runs:{read:async run=>{ calls.push(['read',run]); return {state}; }},
 };
 return {calls,engineOf:async()=>({address:'http://engine',on:profile=>{ calls.push(['on',profile]); return on; }})};
}
const health=()=>upkeepSchedule();

test('one mention starts one Run on the Agent\'s profile, in its own session, after its grant is kept as a hash and handed to the plugin (#1384)',async()=>{
 const {db,updates}=dbOf([row()]);
 const engine=engineOf();
 const grant='G'.repeat(43);
 const done=await keepPlanBoardMentions(db,{health:health(),grantOf:()=>grant,engineOf:engine.engineOf});
 assert.deepEqual(done,{started:1,ended:0,refused:0});
 const session=mentionSession(row().id);
 // The hash first, only while the Run is not started; then the grant to the plugin; then the Run; then its start.
 assert.deepEqual(updates[0].values,{session,grant_hash:grantHash(grant)});
 assert.deepEqual(updates[0].filters.at(-1),['is','started_at',null]);
 assert.notEqual(updates[0].values.grant_hash,grant,'only the grant\'s hash is kept');
 const [grantCall,sendCall]=engine.calls.filter(([kind])=>kind==='grant'||kind==='send');
 assert.deepEqual(grantCall[1],{session,grant,board:'bd',card:'cd',mention:row().id});
 assert.deepEqual(sendCall[1],{session,input:mentionInput({name:'Mona'}),idempotencyKey:`plan-mention:${row().id}`});
 assert.equal(updates[1].values.run,'run-1');
 assert.ok(updates[1].values.started_at);
 assert.ok(engine.calls.some(([kind,profile])=>kind==='on'&&profile==='ag-x'),'on the Agent\'s own profile');
 // The instruction opens with words, not the Member's name, so it reads left to right whatever the name's script.
 assert.match(mentionInput({name:'مراجع'}),/^A Member, مراجع, mentioned you in a comment on a Plan card/);
});

test('a started Run is followed until it ends; then the mention is closed and its grant taken back (#1384)',async()=>{
 const started=row({session:'plan-mention-x',run:'run-1',started_at:'2026-12-06T00:00:01Z'});
 for(const [state,outcome] of [['running',null],['completed','completed'],['failed','failed'],['lost','failed']]) {
  const {db,updates}=dbOf([started]);
  const engine=engineOf(state);
  const done=await keepPlanBoardMentions(db,{health:health(),engineOf:engine.engineOf});
  assert.equal(engine.calls.some(([kind])=>kind==='send'||kind==='grant'),false,'a started Run is never started again');
  if(!outcome) { assert.deepEqual([done.ended,updates.length,engine.calls.some(([kind])=>kind==='end')],[0,0,false],state); continue; }
  assert.equal(done.ended,1,state);
  assert.equal(updates[0].values.outcome,outcome,state);
  assert.deepEqual(updates[0].filters.at(-1),['is','ended_at',null]);
  assert.deepEqual(engine.calls.find(([kind])=>kind==='end')[1],{session:'plan-mention-x'},state);
 }
});

test('a mention no longer allowed is closed as refused, its grant taken back once handed over, and nothing starts (#1384)',async()=>{
 for(const [over,ends] of [[{},false],[{session:'plan-mention-x'},true],[{session:'plan-mention-x',run:'run-1',started_at:'2026-12-06T00:00:01Z'},true]]) {
  const {db,updates}=dbOf([row({allowed:false,...over})]);
  const engine=engineOf();
  const done=await keepPlanBoardMentions(db,{health:health(),engineOf:engine.engineOf});
  assert.deepEqual(done,{started:0,ended:0,refused:1});
  assert.equal(updates[0].values.outcome,'refused');
  assert.equal(engine.calls.some(([kind])=>kind==='send'||kind==='grant'),false);
  assert.equal(engine.calls.some(([kind])=>kind==='end'),ends,JSON.stringify(over));
 }
});

test('the tools\' route reads a grant from its header alone, and knows the three tools\' paths and nothing else (#1384)',()=>{
 const grant='A'.repeat(43);
 assert.equal(grantOf(new Headers({authorization:`Bearer ${grant}`})),grant);
 for(const header of [undefined,'Bearer short',`Basic ${grant}`,`Bearer ${grant}x`]) assert.equal(grantOf(new Headers(header?{authorization:header}:{})),null,String(header));
 const board='70000000-0000-4000-8000-000000000001', comment='73000000-0000-4000-8000-000000000001';
 assert.ok(agentPath('GET',['card'],new URLSearchParams({board})));
 assert.ok(agentPath('GET',['board'],new URLSearchParams({board})));
 assert.ok(agentPath('POST',['comments'],new URLSearchParams()));
 assert.ok(agentPath('POST',['comments',comment,'files'],new URLSearchParams()));
 for(const [method,tool] of [['POST',['card']],['PATCH',['comments']],['DELETE',['comments']],['GET',['cards']],['POST',['cards','x','move']],['PUT',['comments',comment,'files']],['GET',['comments',comment,'files']]])
  assert.equal(agentPath(method,tool,new URLSearchParams({board})),null,`${method} ${tool.join('/')}`);
});
