import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grantHash } from '../lib/plan-board-mentions.mjs';
import { actInput, actSession, keepPlanBoardActs } from '../lib/plan-board-acts.mjs';
import { upkeepSchedule } from '../lib/upkeep-schedule.mjs';

// #1385: the worker's pass over the AI acts on Plan cards (lib/plan-board-acts.mjs), with its database and the Company's
// Engine stood in. One act starts one Run of the main Agent on its profile, in a session named for the act, after the
// grant's hash, the Agent it starts with and the words it is asked were kept; the plugin holds the act's card, or for a
// card made from an image its list; a Run that ended is closed, as noModel when the Engine had no model sign-in.
// tests/plan-board-ai-acts.spec.ts walks the whole with the real worker.
const company='10000000-0000-0000-0000-000000000001';
const row=(over={})=>({id:'b1385000-0000-4000-8000-000000000001',company_id:company,act:'summary',agent_id:'main',person_id:'p1',board_id:'bd',card_id:'cd',list_id:null,prompt:null,
 session:null,run:null,input:null,started_at:null,asked_at:'2026-12-06T00:00:00Z',profile:'co-main',allowed:true,...over});

function dbOf(rows) {
 const updates=[], asked=[];
 const db={
  rpc:async(name,args)=>{
   asked.push([name,args]);
   if(name==='plan_board_act_granted') return {data:[{act:rows[0].id}],error:null};
   assert.equal(name,'plan_board_act_work');
   return {data:args?.after?[]:rows,error:null};
  },
  from:table=>{
   if(table==='people') return {select:()=>({eq:()=>({maybeSingle:async()=>({data:{name:'Mona'}})})})};
   assert.equal(table,'plan_board_acts');
   return {update:values=>{
    const filters=[];
    const chain={eq:(column,value)=>{ filters.push(['eq',column,value]); return chain; },is:(column,value)=>{ filters.push(['is',column,value]); updates.push({values,filters}); return Promise.resolve({error:null}); }};
    return chain;
   }};
  },
 };
 return {db,updates,asked};
}
function engineOf(read={state:'running'}) {
 const calls=[];
 const on={
  plugin:{grantPlanRun:async one=>{ calls.push(['grant',one]); return {state:'granted'}; },endPlanRun:async one=>{ calls.push(['end',one]); return {state:'ended'}; }},
  sessions:{send:async one=>{ calls.push(['send',one]); return 'run-1'; }},
  runs:{read:async()=>read},
 };
 return {calls,engineOf:async()=>({address:'http://engine',on:profile=>{ calls.push(['on',profile]); return on; }})};
}

test('one act starts one Run of the main Agent on its profile, after its grant, its Agent and its words are kept (#1385)',async()=>{
 const {db,updates,asked}=dbOf([row()]);
 const engine=engineOf();
 const grant='G'.repeat(43);
 assert.deepEqual(await keepPlanBoardActs(db,{health:upkeepSchedule(),grantOf:()=>grant,engineOf:engine.engineOf}),{started:1,ended:0,refused:0});
 const session=actSession(row().id);
 assert.deepEqual(updates[0].values,{session,grant_hash:grantHash(grant),input:actInput({name:'Mona'},'summary'),profile:'co-main',agent_id:'main'});
 assert.deepEqual(asked.find(([name])=>name==='plan_board_act_granted'),['plan_board_act_granted',{asked:grant}]);
 assert.deepEqual(engine.calls.find(([kind])=>kind==='grant')[1],{session,grant,board:'bd',card:'cd',mention:row().id});
 assert.deepEqual(engine.calls.find(([kind])=>kind==='send')[1],{session,input:actInput({name:'Mona'},'summary'),idempotencyKey:`plan-act:${row().id}`});
 assert.ok(engine.calls.some(([kind,profile])=>kind==='on'&&profile==='co-main'),'on the main Agent\'s own profile');
});

test('a card made from an image is held by its list, and each act asks for its own suggestion tool\'s answer (#1385)',async()=>{
 const {db}=dbOf([row({act:'card',card_id:null,list_id:'ls'})]);
 const engine=engineOf();
 await keepPlanBoardActs(db,{health:upkeepSchedule(),grantOf:()=>'G'.repeat(43),engineOf:engine.engineOf});
 assert.equal(engine.calls.find(([kind])=>kind==='grant')[1].card,'ls');
 for(const [act,answer] of [['summary','as `summary`'],['checklist','as `checklist`'],['cover','as `image`'],['card','as `card`']]) {
  const said=actInput({name:'مراجع'},act);
  assert.match(said,/^A Member, مراجع, asked you /,act);
  assert.ok(said.includes('gtmworks_plan_suggest')&&said.includes(answer),act);
  assert.match(said,/you change nothing on the board yourself/,act);
 }
 // What the person described goes with the act's words.
 assert.match(actInput({name:'Mona'},'cover','A sunrise over the city'),/They described what they want: A sunrise over the city\n\nRead the card/);
 assert.doesNotMatch(actInput({name:'Mona'},'checklist',null),/described/);
});

test('a Run that ended closes its act: completed, failed, or noModel when the Engine had no model sign-in, and its grant is taken back (#1385)',async()=>{
 for(const [read,outcome] of [[{state:'running'},null],[{state:'completed'},'completed'],[{state:'failed'},'failed'],[{state:'failed',noModel:true},'noModel'],
  [{state:'failed',modelRefused:'credit'},'failed'],[{state:'stopped'},'failed'],[{state:'lost'},'failed'],[{state:'paused'},'failed']]) {
  const {db,updates}=dbOf([row({session:'plan-act-x',run:'run-1',started_at:'2026-12-06T00:00:01Z'})]);
  const engine=engineOf(read);
  const done=await keepPlanBoardActs(db,{health:upkeepSchedule(),engineOf:engine.engineOf});
  const label=JSON.stringify(read);
  if(!outcome) { assert.deepEqual([done.ended,updates.length],[0,0],label); continue; }
  assert.equal(updates[0].values.outcome,outcome,label);
  assert.deepEqual(engine.calls.find(([kind])=>kind==='end')[1],{session:'plan-act-x'},label);
 }
});

test('an act no longer allowed is closed as refused and nothing starts (#1385)',async()=>{
 const {db,updates}=dbOf([row({allowed:false})]);
 const engine=engineOf();
 assert.deepEqual(await keepPlanBoardActs(db,{health:upkeepSchedule(),engineOf:engine.engineOf}),{started:0,ended:0,refused:1});
 assert.equal(updates[0].values.outcome,'refused');
 assert.equal(engine.calls.some(([kind])=>kind==='send'||kind==='grant'),false);
});
