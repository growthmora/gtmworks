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

/** A database that answers the work list a page at a time, whether a grant still answers, and records each update. */
function dbOf(rows,{granted=true,page=200}={}) {
 const updates=[], asked=[];
 const db={
  rpc:async(name,args)=>{
   asked.push([name,args]);
   if(name==='plan_board_mention_granted') return {data:granted?[{mention:rows[0].id}]:[],error:null};
   assert.equal(name,'plan_board_mention_work');
   const after=args?.after, from=after?rows.findIndex(one=>one.id===after)+1:0;
   return {data:rows.slice(from,from+page),error:null};
  },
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
 return {db,updates,asked};
}
/** A Company's Engine with one profile: what it was asked, and the Run state it answers. */
function engineOf(state='running',standing=[]) {
 const calls=[];
 const on={
  plugin:{pauses:async()=>({state:'found',standing}),grantPlanRun:async asked=>{ calls.push(['grant',asked]); return {state:'granted'}; },endPlanRun:async asked=>{ calls.push(['end',asked]); return {state:'ended'}; }},
  sessions:{send:async asked=>{ calls.push(['send',asked]); return 'run-1'; }},
  runs:{read:async run=>{ calls.push(['read',run]); return {state}; },stop:async run=>{ calls.push(['stop',run]); return {state:'stopped'}; }},
 };
 return {calls,engineOf:async()=>({address:'http://engine',on:profile=>{ calls.push(['on',profile]); return on; }})};
}
const health=()=>upkeepSchedule();

test('one mention starts one Run on the Agent\'s profile, in its own session, after its grant is kept as a hash and handed to the plugin (#1384)',async()=>{
 const {db,updates,asked}=dbOf([row()]);
 const engine=engineOf();
 const grant='G'.repeat(43);
 const done=await keepPlanBoardMentions(db,{health:health(),grantOf:()=>grant,engineOf:engine.engineOf});
 assert.deepEqual(done,{started:1,ended:0,refused:0});
 const session=mentionSession(row().id);
 // The hash first, with the words the Agent is asked and the profile its Run is on, only while the Run is not started; then whether the grant still
 // answers, read now rather than when the list was; then the grant to the plugin; then the Run; then its start.
 assert.deepEqual(updates[0].values,{session,grant_hash:grantHash(grant),input:mentionInput({name:'Mona'}),profile:'ag-x'});
 assert.deepEqual(asked.find(([name])=>name==='plan_board_mention_granted'),['plan_board_mention_granted',{asked:grant}]);
 assert.deepEqual(updates[0].filters.at(-1),['is','started_at',null]);
 assert.notEqual(updates[0].values.grant_hash,grant,'only the grant\'s hash is kept');
 const [grantCall,sendCall]=engine.calls.filter(([kind])=>kind==='grant'||kind==='send');
 assert.deepEqual(grantCall[1],{session,grant,board:'bd',card:'cd',mention:row().id});
 assert.deepEqual(sendCall[1],{session,input:mentionInput({name:'Mona'}),idempotencyKey:`plan-mention:${row().id}`});
 assert.equal(updates[1].values.run,'run-1');
 assert.ok(updates[1].values.started_at);
 assert.ok(engine.calls.some(([kind,profile])=>kind==='on'&&profile==='ag-x'),'on the Agent\'s own profile');
 // The instruction opens with words, not the Member's name, so it reads left to right whatever the name's script.
 assert.match(mentionInput({name:'Rita'}),/^A Member, Rita, mentioned you in a comment on a Plan card/);
});

test('a start tried again sends the words it sent first, and a mention no longer allowed when its Run would be sent is not sent (#1384)',async()=>{
 const said='A Member, Mona, mentioned you in a comment on a Plan card and is waiting for your answer there.';
 const {db,updates}=dbOf([row({session:mentionSession(row().id),input:said})]);
 const engine=engineOf();
 await keepPlanBoardMentions(db,{health:health(),engineOf:engine.engineOf});
 assert.equal(updates[0].values.input,said);
 assert.equal(engine.calls.find(([kind])=>kind==='send')[1].input,said,'the same words, whatever the Member\'s name is now');
 const refused=dbOf([row()],{granted:false});
 const later=engineOf();
 const done=await keepPlanBoardMentions(refused.db,{health:health(),engineOf:later.engineOf});
 assert.deepEqual(done,{started:0,ended:0,refused:0});
 assert.equal(later.calls.some(([kind])=>kind==='send'||kind==='grant'),false,'nothing handed to the Engine; the next pass closes it as refused');
});

test('a pass reads every open mention a page at a time, so mentions an unanswering Engine holds never keep the rest from their turn (#1384)',async()=>{
 const rows=Array.from({length:450},(_,at)=>row({id:`b1384000-0000-4000-8000-${String(at).padStart(12,'0')}`,company_id:at<400?'stuck':company,allowed:at>=400?false:true}));
 const {db,asked}=dbOf(rows);
 const engine=engineOf();
 const done=await keepPlanBoardMentions(db,{health:health(),engineOf:async id=>id==='stuck'?null:engine.engineOf()});
 assert.equal(done.refused,50,'the mentions after the first 400 are reached');
 assert.deepEqual(asked.filter(([name])=>name==='plan_board_mention_work').map(([,args])=>args?.after??null),[null,rows[199].id,rows[399].id]);
});

test('a started Run is followed until it ends; then the mention is closed and its grant taken back (#1384)',async()=>{
 const started=row({session:'plan-mention-x',run:'run-1',started_at:'2026-12-06T00:00:01Z'});
 for(const [state,outcome] of [['running',null],['completed','completed'],['failed','failed'],['lost','failed'],['paused','failed']]) {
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

test('the tools\' route reads a grant from its header alone, and knows the Plan card tools\' paths and nothing else (#1384, #1385)',()=>{
 const grant='A'.repeat(43);
 assert.equal(grantOf(new Headers({authorization:`Bearer ${grant}`})),grant);
 for(const header of [undefined,'Bearer short',`Basic ${grant}`,`Bearer ${grant}x`]) assert.equal(grantOf(new Headers(header?{authorization:header}:{})),null,String(header));
 const board='70000000-0000-4000-8000-000000000001', comment='73000000-0000-4000-8000-000000000001';
 assert.ok(agentPath('GET',['card'],new URLSearchParams({board})));
 assert.ok(agentPath('GET',['board'],new URLSearchParams({board})));
 assert.ok(agentPath('POST',['comments'],new URLSearchParams()));
 assert.ok(agentPath('POST',['comments',comment,'files'],new URLSearchParams()));
 // An AI act's: the image a card is made from, and the suggestion it hands, as words or as a cover image (#1385).
 assert.ok(agentPath('GET',['image'],new URLSearchParams()));
 assert.ok(agentPath('POST',['suggestion'],new URLSearchParams()));
 assert.ok(agentPath('POST',['suggestion','image'],new URLSearchParams()));
 for(const [method,tool] of [['POST',['card']],['PATCH',['comments']],['DELETE',['comments']],['GET',['cards']],['POST',['cards','x','move']],['PUT',['comments',comment,'files']],['GET',['comments',comment,'files']],['GET',['suggestion']],['POST',['image']],['PUT',['suggestion','image']]])
  assert.equal(agentPath(method,tool,new URLSearchParams({board})),null,`${method} ${tool.join('/')}`);
});

test('a mention an Agent\'s rule asked for starts the mentioned Agent\'s Run with words that name nobody (#5563)',async()=>{
 const {db,updates}=dbOf([row({person_id:null})]);
 const engine=engineOf();
 assert.deepEqual(await keepPlanBoardMentions(db,{health:health(),engineOf:engine.engineOf}),{started:1,ended:0,refused:0});
 const sent=engine.calls.filter(([kind])=>kind==='send');
 assert.equal(sent.length,1);
 assert.equal(sent[0][1].input,mentionInput(null));
 assert.equal(updates[0].values.input,mentionInput(null));
 assert.doesNotMatch(mentionInput(null),/A Member|null|undefined/);
});

test('a mention a rule wrote waits while its Agent is paused, its Run is ended by a Pause, and it starts again as a new Run after the lift (#5938)',async()=>{
 const waits=dbOf([row({held:true})]), idle=engineOf();
 assert.deepEqual(await keepPlanBoardMentions(waits.db,{health:health(),engineOf:idle.engineOf}),{started:0,ended:0,refused:0});
 assert.deepEqual([waits.updates,idle.calls],[[],[]],'nothing starts');
 // Paused since the database last heard: the Engine says so.
 const late=dbOf([row({by_rule:true,held:false})]), says=engineOf('running',[{scope:'team',person:'p1'}]);
 assert.deepEqual(await keepPlanBoardMentions(late.db,{health:health(),engineOf:says.engineOf}),{started:0,ended:0,refused:0});
 assert.deepEqual(late.updates,[]); assert.ok(!says.calls.some(([kind])=>kind==='send'));
 const runs=dbOf([row({held:true,session:'s1',run:'run-1',started_at:'2026-12-06T00:00:10Z'})]), cut=engineOf();
 assert.deepEqual(await keepPlanBoardMentions(runs.db,{health:health(),engineOf:cut.engineOf}),{started:0,ended:0,refused:0});
 assert.ok(cut.calls.some(([kind,run])=>kind==='stop'&&run==='run-1'));
 const {cut_at:at,...back}=runs.updates[0].values;
 assert.deepEqual(back,{run:null,started_at:null}); assert.ok(at);
 const after=dbOf([row({session:'s1',input:'Read the card.',cut_at:'2026-12-06T00:01:00+00:00'})]), again=engineOf();
 assert.equal((await keepPlanBoardMentions(after.db,{health:health(),engineOf:again.engineOf})).started,1);
 const key=again.calls.find(([kind])=>kind==='send')?.[1].idempotencyKey;
 assert.notEqual(key,`plan-mention:${row().id}`,'the Engine would answer the cut Run to the same key');
});
