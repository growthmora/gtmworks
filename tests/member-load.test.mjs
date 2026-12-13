import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compare, compareMarkdown, levelReport, markdown, replay, runReport, stages as stageList } from './member-load/measure.mjs';
import { deliveryEvidence, deliveryFaults } from './member-load/delivery.mjs';
import { ramp, stopReason } from './member-load/guard.mjs';

// #3080: the measured report of simultaneous Members, judged from the samples the browser workload took
// (tests/member-load.spec.ts). The numbers here are worked by hand, never by the module's own sums. #3104: each journey
// (the Team chat's open, the private Conversation) is judged on its own samples, and delivery not verified passes nothing.
const ok=(stage,ms,extra={})=>({stage,ms,state:'ok',kind:'private',cold:false,mode:'live',...extra});

test('a stage reports its nearest-rank p50 and p95 over the samples measured, and passes under its target',()=>{
 // 20 opens: 100, 110, …, 290 ms. Nearest rank: p50 is the 10th (190), p95 the 19th (280).
 const samples=Array.from({length:20},(_,at)=>ok('firstByte',100+10*at));
 const stages=levelReport({level:1,samples},20).journeys.private.stages;
 assert.equal(stages.firstByte.measured,20);
 assert.equal(stages.firstByte.p50,190);
 assert.equal(stages.firstByte.p95,280);
 assert.equal(stages.firstByte.target,1000);
 assert.equal(stages.firstByte.verdict,'pass');
});

test('a stage with nothing measured is unavailable, never zero, and a timed-out or failed sample fails it whatever its p95',()=>{
 const missing=levelReport({level:1,samples:[{stage:'messages',ms:null,state:'unavailable',kind:'team'}]}).journeys.team.stages.messages;
 assert.equal(missing.measured,0);
 assert.equal(missing.p50,null);
 assert.equal(missing.p95,null);
 assert.equal(missing.unavailable,1);
 assert.equal(missing.verdict,'inconclusive');
 // A judged stage nobody sampled at all is inconclusive too.
 assert.equal(levelReport({level:1,samples:[]}).journeys.private.stages.details.verdict,'inconclusive');
 // 19 fast draws and one that never came: the p95 of the 19 is fast, yet the stage fails, naming the one timed out.
 const late=levelReport({level:3,samples:[...Array.from({length:19},()=>ok('ownDrawn',50)),{stage:'ownDrawn',ms:null,state:'timedOut',kind:'private'}]}).journeys.private.stages.ownDrawn;
 assert.equal(late.p95,50);
 assert.equal(late.timedOut,1);
 assert.equal(late.verdict,'fail');
 const failed=levelReport({level:3,samples:[ok('replyDrawn',20),{stage:'replyDrawn',ms:null,state:'failed',kind:'private'}]}).journeys.private.stages.replyDrawn;
 assert.equal(failed.failed,1);
 assert.equal(failed.verdict,'fail');
});

test('the Turn\'s start and the model\'s time are reported with no target and never judged',()=>{
 const stages=levelReport({level:1,samples:[ok('turnStart',4000),ok('model',9000)]}).journeys.private.stages;
 assert.equal(stages.turnStart.target,null);
 assert.equal(stages.turnStart.p95,4000);
 assert.equal(stages.turnStart.verdict,'reported');
 assert.equal(stages.model.verdict,'reported');
 // The model's time not read at all: unavailable, never 0, and still no reason for its level not to pass.
 const unread=levelReport({level:1,samples:[{stage:'model',ms:null,state:'unavailable',kind:'private'}]}).journeys.private.stages.model;
 assert.equal(unread.p95,null);
 assert.equal(unread.verdict,'unavailable');
 const run=runReport({levels:[{...levelOf(1),samples:[...levelOf(1).samples.filter(sample=>sample.stage!=='model'),{stage:'model',ms:null,state:'unavailable',kind:'private'}]}],minimum:20});
 assert.equal(run.levels[0].journeys.private.stages.model.verdict,'unavailable');
 assert.equal(run.highestPassed,1);
});

test('the page\'s own readiness and the scripted press, its setup waits included, are reported apart beside the Agent details, with no target',()=>{
 const stages=levelReport({level:1,samples:[ok('sendable',900),ok('ready',38000)]}).journeys.private.stages;
 assert.equal(stageList.find(stage=>stage.key==='sendable')?.label,'Open to Send ready (the page)');
 assert.equal(stageList.find(stage=>stage.key==='ready')?.label,'Open to Send pressed (the script, its setup waits included)');
 assert.equal(stages.sendable.target,null);
 assert.equal(stages.sendable.p95,900);
 assert.equal(stages.ready.p95,38000);
 assert.equal(stages.ready.verdict,'reported');
 assert.deepEqual(Object.keys(stages).slice(2,6),['details','sendable','ready','ownDrawn']);
 // Neither is asked of a report written before the page's readiness was read: unavailable stops nothing.
 assert.equal(runReport({levels:[levelOf(1)],minimum:20}).levels[0].journeys.private.stages.sendable.verdict,'unavailable');
});

test('a Turn start that never came fails its stage though no target is set, and the delayed-read recovery samples are listed apart, not judged',()=>{
 const missing=levelReport({level:1,samples:[ok('turnStart',300),{stage:'turnStart',ms:null,state:'timedOut',kind:'private'}]}).journeys.private.stages.turnStart;
 assert.equal(missing.verdict,'fail');
 // The one read the workload holds back on purpose (the recovery check) took 5 s; the stage is judged on the others.
 const stages=levelReport({level:1,samples:[ok('messages',300),ok('messages',5000,{delayed:true})]}).journeys.private.stages;
 assert.equal(stages.messages.p95,300);
 assert.equal(stages.messages.delayed,1);
 assert.equal(stages.messages.verdict,'pass');
});

// A level whose every stage of both journeys was measured `count` times at `ms`, with `slow` taking another time, and
// its delivery verified unless faults or missing views are given.
const delivered=(faults=[],missing=[])=>({verdict:faults.length?'fail':missing.length?'inconclusive':'verified',faults,missing});
const levelOf=(level,{count=20,ms=100,slow={},faults=[],missing=[],stopped=null}={})=>({level,samples:[
 ...['firstByte','messages'].flatMap(stage=>Array.from({length:count},()=>ok(stage,slow[stage]??ms,{kind:'team'}))),
 ...['firstByte','messages','details','ownDrawn','turnStart','model','replyDrawn'].flatMap(stage=>Array.from({length:count},()=>ok(stage,slow[stage]??ms)))],delivery:delivered(faults,missing),stopped});

test('the run names the highest level that passed and the first target unmet, a level failing on its p95',()=>{
 // One Member passes; three Members draw their own message in 240 ms at p95, past its 200 ms.
 const run=runReport({levels:[levelOf(1),levelOf(3,{slow:{ownDrawn:240}})],minimum:20});
 assert.deepEqual(run.levels.map(level=>level.verdict),['pass','fail']);
 assert.equal(run.highestPassed,1);
 assert.deepEqual(run.firstUnmet,{level:3,journey:'private',stage:'ownDrawn',label:'Private Conversation, Send to own message drawn',p95:240,target:200,verdict:'fail',why:'p95 240 ms is not under 200 ms'});
});

test('a level with fewer measured samples than asked or a stop is inconclusive, lost work fails, and each says why',()=>{
 const short=runReport({levels:[levelOf(1,{count:5})],minimum:20});
 assert.equal(short.levels[0].passed,false);
 assert.equal(short.levels[0].verdict,'inconclusive');
 assert.equal(short.highestPassed,null);
 assert.equal(short.firstUnmet.why,'5 measured of the 20 asked');
 assert.equal(short.firstUnmet.label,'Team chat, First byte');
 const stopped=runReport({levels:[levelOf(1),levelOf(3,{count:4,stopped:'3 errors, past the 2 allowed'})],minimum:20});
 assert.equal(stopped.highestPassed,1);
 assert.equal(stopped.levels[1].stopped,'3 errors, past the 2 allowed');
 assert.equal(stopped.firstUnmet.why,'stopped: 3 errors, past the 2 allowed');
 assert.equal(stopped.levels[1].verdict,'inconclusive');
 const lost=runReport({levels:[levelOf(1,{faults:[{kind:'duplicated',marker:'m-1',viewer:'omar',conversation:'private'}]})],minimum:20});
 assert.equal(lost.levels[0].passed,false);
 assert.equal(lost.levels[0].verdict,'fail');
 assert.deepEqual(lost.firstUnmet,{level:1,journey:null,stage:'delivery',label:'Exactly-once delivery, audience and order',p95:null,target:null,verdict:'fail',why:'1 duplicated'});
 // A level above one that failed is not the highest passed, even if it passed itself.
 assert.equal(runReport({levels:[levelOf(1,{count:3}),levelOf(3)],minimum:20}).highestPassed,null);
});

// Omar's and Nour's private Conversations, and the Team chat both read.
const conversations=[{id:'omar-own',readers:['omar']},{id:'nour-own',readers:['nour']},{id:'team',readers:['omar','nour']}];
const person=text=>({role:'person',text}); const agent=text=>({role:'agent',text});
const said=marker=>`Load check ${marker}\nREPLY done ${marker}`;

test('each message and its reply drawn once, in order, only where its readers are, is no fault',()=>{
 const sent=[{marker:'ml-00000001',conversation:'omar-own'},{marker:'ml-00000002',conversation:'omar-own'},{marker:'ml-00000003',conversation:'nour-own'}];
 const views=[
  {viewer:'omar',conversation:'omar-own',rows:[person('Earlier words'),agent('Earlier reply'),person(said('ml-00000001')),agent('done ml-00000001'),person(said('ml-00000002')),agent('done ml-00000002')]},
  {viewer:'nour',conversation:'nour-own',rows:[person(said('ml-00000003')),agent('done ml-00000003')]},
  {viewer:'omar',conversation:'team',rows:[person('The busy chat'),agent('Working on it')]},
  {viewer:'nour',conversation:'team',rows:[person('The busy chat'),agent('Working on it')]},
 ];
 assert.deepEqual(deliveryFaults({conversations,sent,views}),[]);
});

test('a message lost, drawn twice, shown to another Member or out of order is named with where it was seen',()=>{
 const sent=[{marker:'ml-0000000a',conversation:'omar-own'},{marker:'ml-0000000b',conversation:'omar-own'},{marker:'ml-0000000c',conversation:'nour-own'}];
 const views=[
  // b before a, a's reply twice, and Nour's message in Omar's own.
  {viewer:'omar',conversation:'omar-own',rows:[person(said('ml-0000000b')),agent('done ml-0000000b'),person(said('ml-0000000a')),agent('done ml-0000000a'),agent('done ml-0000000a'),person(said('ml-0000000c'))]},
  // Nour's reply never came, and her message shows in the Team chat.
  {viewer:'nour',conversation:'nour-own',rows:[person(said('ml-0000000c'))]},
  {viewer:'nour',conversation:'team',rows:[person(said('ml-0000000c'))]},
  // Omar opened Nour's own Conversation and saw it.
  {viewer:'omar',conversation:'nour-own',rows:[person(said('ml-0000000c'))]},
 ];
 assert.deepEqual(deliveryFaults({conversations,sent,views}),[
  {kind:'disordered',marker:'ml-0000000b',viewer:'omar',conversation:'omar-own',detail:'drawn before ml-0000000a, which was sent ahead of it'},
  {kind:'duplicated',marker:'ml-0000000a',viewer:'omar',conversation:'omar-own',detail:'its reply drawn 2 times'},
  {kind:'misrouted',marker:'ml-0000000c',viewer:'omar',conversation:'omar-own',detail:'drawn where its Conversation is not'},
  {kind:'lost',marker:'ml-0000000c',viewer:'nour',conversation:'nour-own',detail:'its reply not drawn'},
  {kind:'misrouted',marker:'ml-0000000c',viewer:'nour',conversation:'team',detail:'drawn where its Conversation is not'},
  {kind:'misrouted',marker:'ml-0000000c',viewer:'omar',conversation:'nour-own',detail:'drawn to a Member who may not read it'},
 ]);
});

test('the ramp starts with one Member, climbs, and is bounded by the Members the lane has',()=>{
 assert.deepEqual(ramp('1,3',{members:9}),[1,3]);
 assert.deepEqual(ramp(' 1, 3 ,6 ',{members:9}),[1,3,6]);
 assert.throws(()=>ramp('3,6',{members:9}),/starts with 1 Member/);
 assert.throws(()=>ramp('1,3,3',{members:9}),/climbs/);
 assert.throws(()=>ramp('1,12',{members:9}),/at most 9 Members/);
 assert.throws(()=>ramp('1,x',{members:9}),/whole numbers/);
 assert.throws(()=>ramp('1,2,3,4,5,6,7',{members:9}),/at most 6 levels/);
});

test('the workload stops on errors past its allowance, a loaded host, low memory or a level running too long',()=>{
 const calm={errors:0,maxErrors:2,load:1.2,cores:4,freeRatio:0.5,elapsedMs:30000,limitMs:600000};
 assert.equal(stopReason(calm),null);
 assert.equal(stopReason({...calm,errors:3}),'3 errors, past the 2 allowed');
 assert.equal(stopReason({...calm,load:9.1}),'load average 9.1 on 4 cores, past 8');
 assert.equal(stopReason({...calm,freeRatio:0.06}),'memory 6% free, under 10%');
 assert.equal(stopReason({...calm,elapsedMs:610000}),'ran 610 s, past the 600 s allowed');
 // A load limit chosen for the run replaces twice the cores, and is named as the limit passed.
 assert.equal(stopReason({...calm,load:9.1,maxLoad:12}),null);
 assert.equal(stopReason({...calm,load:12.4,maxLoad:12}),'load average 12.4 on 4 cores, past 12');
});

test('two runs compare stage by stage, a level or a number missing on one side shown as unavailable, never 0',()=>{
 const before=runReport({levels:[levelOf(1),levelOf(3,{slow:{ownDrawn:240}})],minimum:20});
 const after=runReport({levels:[levelOf(1,{slow:{ownDrawn:150}})],minimum:20});
 const rows=compare(before,after).stages;
 assert.deepEqual(rows.find(row=>row.level===1&&row.stage==='ownDrawn'),{level:1,journey:'private',stage:'ownDrawn',label:'Private Conversation, Send to own message drawn',before:{p50:100,p95:100,verdict:'pass'},after:{p50:150,p95:150,verdict:'pass'},p95Change:50});
 assert.deepEqual(rows.find(row=>row.level===3&&row.stage==='ownDrawn'),{level:3,journey:'private',stage:'ownDrawn',label:'Private Conversation, Send to own message drawn',before:{p50:240,p95:240,verdict:'fail'},after:null,p95Change:null});
 // The Team chat's own stages are compared apart from the private Conversation's.
 assert.deepEqual(rows.filter(row=>row.level===1&&row.stage==='firstByte').map(row=>row.journey),['team','private']);
 assert.deepEqual(compare(before,after).levels,[{level:1,before:{verdict:'pass',comparable:true},after:{verdict:'pass',comparable:true}},{level:3,before:{verdict:'fail',comparable:true},after:null}]);
 const text=compareMarkdown(before,after);
 assert.match(text,/^\| 3 \| Private Conversation, Send to own message drawn \| 240 ms \(fail\) \| unavailable \| unavailable \|$/m);
 assert.match(text,/^\| 1 \| Private Conversation, Send to own message drawn \| 100 ms \(pass\) \| 150 ms \(pass\) \| \+50 ms \|$/m);
 assert.match(text,/^\| 3 \| fail \| not run \|$/m);
});

test('the written report shows each stage\'s numbers, a missing one as unavailable, and the run\'s verdict',()=>{
 const run=runReport({levels:[levelOf(1,{count:20}),{level:3,samples:[{stage:'details',ms:null,state:'unavailable',kind:'private'}],delivery:delivered(),stopped:null}],minimum:20});
 const text=markdown({...run,environment:{date:'2026-12-12',engine:'fake',version:'abc1234'}});
 assert.match(text,/^\| First byte \| 20 \| 20 \| 100 ms \| 100 ms \| < 1000 ms \| 0 \| 0 \| 0 \| pass \|$/m);
 assert.match(text,/^\| Agent details \| 1 \| 0 \| unavailable \| unavailable \| < 1000 ms \| 0 \| 0 \| 1 \| inconclusive \|$/m);
 assert.match(text,/^\| Model time \| 20 \| 20 \| 100 ms \| 100 ms \| none set \| 0 \| 0 \| 0 \| reported \|$/m);
 assert.match(text,/Highest level that passed, with every level below it: \*\*1 Member\*\*/);
 assert.match(text,/First condition unmet: \*\*3 Members, Team chat, First byte\*\* \(inconclusive\): nothing measured/);
 assert.match(text,/^### Team chat: pass$/m);
 assert.match(text,/^## 3 Members at once: inconclusive$/m);
});

// #3104's first counterexample: the Team chat and the private Conversation share the open's stages. 20 Team chat opens
// at 200 ms, 18 private opens at 300 ms and two at 1500 ms. Pooled, the 40 sorted put the nearest-rank p95 at the 38th,
// 300 ms, a pass; the private Conversation's own 20 put it at the 19th, 1500 ms, a miss of its 1000 ms target.
const opens=({team,private:own,order=list=>list})=>{
 const base=levelOf(1);
 const rest=base.samples.filter(sample=>sample.stage!=='messages');
 return {...base,samples:order([...rest,...team.map(ms=>ok('messages',ms,{kind:'team'})),...own.map(ms=>ok('messages',ms))])};
};
const slowPrivate=[...Array(18).fill(300),1500,1500];
const twenty=Array(20).fill(200);

test('a fast Team chat does not hide a slow private Conversation, nor the other way round, whatever the samples\' order',()=>{
 const pooled=[...twenty,...slowPrivate].sort((a,b)=>a-b);
 assert.equal(pooled[Math.ceil(0.95*pooled.length)-1],300);
 const orders={asTaken:list=>list,reversed:list=>[...list].reverse(),interleaved:list=>[...list.filter((_,at)=>at%2),...list.filter((_,at)=>at%2===0)]};
 for(const [name,order] of Object.entries(orders)) {
  const run=runReport({levels:[opens({team:twenty,private:slowPrivate,order})],minimum:20});
  const level=run.levels[0];
  assert.equal(level.journeys.team.stages.messages.p95,200,name);
  assert.equal(level.journeys.team.verdict,'pass',name);
  assert.equal(level.journeys.private.stages.messages.p95,1500,name);
  assert.equal(level.journeys.private.stages.messages.verdict,'fail',name);
  assert.equal(level.verdict,'fail',name);
  assert.deepEqual(run.firstUnmet,{level:1,journey:'private',stage:'messages',label:'Private Conversation, First visible real messages',p95:1500,target:1000,verdict:'fail',why:'p95 1500 ms is not under 1000 ms'},name);
  // The slow journey swapped: the Team chat's two slow opens fail it, the private Conversation passing.
  const swapped=runReport({levels:[opens({team:slowPrivate,private:twenty,order})],minimum:20});
  assert.equal(swapped.levels[0].journeys.team.verdict,'fail',name);
  assert.equal(swapped.levels[0].journeys.private.verdict,'pass',name);
  assert.equal(swapped.firstUnmet.label,'Team chat, First visible real messages',name);
 }
});

test('the samples asked are asked of each journey, not of their sum, and a held-back recovery read counts toward none',()=>{
 // 20 Team chat opens and 19 private ones: 39 together, yet the private Conversation is short of its 20.
 const short=runReport({levels:[opens({team:twenty,private:Array(19).fill(200)})],minimum:20});
 assert.equal(short.levels[0].journeys.team.verdict,'pass');
 assert.equal(short.levels[0].journeys.private.stages.messages.verdict,'inconclusive');
 assert.equal(short.levels[0].verdict,'inconclusive');
 assert.deepEqual(short.firstUnmet,{level:1,journey:'private',stage:'messages',label:'Private Conversation, First visible real messages',p95:200,target:1000,verdict:'inconclusive',why:'19 measured of the 20 asked'});
 assert.equal(short.highestPassed,null);
 // The other way round.
 assert.equal(runReport({levels:[opens({team:Array(19).fill(200),private:twenty})],minimum:20}).firstUnmet.label,'Team chat, First visible real messages');
 // A delayed recovery read, slow on purpose, is neither judged nor counted: 19 measured still.
 const held=opens({team:twenty,private:Array(19).fill(200)});
 const recovered=runReport({levels:[{...held,samples:[...held.samples,ok('messages',5000,{delayed:true,mode:'replayed'})]}],minimum:20});
 assert.equal(recovered.levels[0].journeys.private.stages.messages.delayed,1);
 assert.equal(recovered.levels[0].journeys.private.stages.messages.p95,200);
 assert.equal(recovered.levels[0].journeys.private.tags.replayed,1);
 assert.equal(recovered.firstUnmet.why,'19 measured of the 20 asked');
 // The Team chat is never asked the private Conversation's stages: it has none of them, and passes on its own two.
 assert.deepEqual(Object.keys(short.levels[0].journeys.team.stages),['firstByte','messages']);
});

// #3104's second counterexample, from the workload's evidence: Omar's page drew his exchange, the Team chat drew nothing of
// it, and the Engine's stored session could not be read.
const evidence=({engine='rows',page='rows',extra=[]}={})=>{
 const sent=[{marker:'ml-000000e1',conversation:'omar-own'}];
 const exchange=[person(said('ml-000000e1')),agent('done ml-000000e1')];
 const views=[{viewer:'omar',conversation:'team',rows:[person('The busy chat')]}];
 const missing=[];
 if(page==='rows') views.push({viewer:'omar',conversation:'omar-own',rows:exchange});
 else if(page==='empty') views.push({viewer:'omar',conversation:'omar-own',rows:[]});
 else missing.push({viewer:'omar',conversation:'omar-own',source:'page',reason:'their own Conversation drew no real message within 15 s'});
 if(engine==='rows') views.push({viewer:'Engine',conversation:'omar-own',rows:[...exchange,...extra]});
 else if(engine==='empty') views.push({viewer:'Engine',conversation:'omar-own',rows:[]});
 else missing.push({viewer:'Engine',conversation:'omar-own',source:'engine',reason:'the Engine\'s session s-1 answered 503'});
 return deliveryEvidence({conversations:[{id:'omar-own',readers:['omar','Engine']},{id:'team',readers:['omar']}],sent,views,missing});
};

test('delivery not verified on every required view leaves a level inconclusive, never passed and never proven lost',()=>{
 const unread=evidence({engine:'missing'});
 assert.equal(unread.verdict,'inconclusive');
 assert.deepEqual(unread.faults,[]);
 const run=runReport({levels:[{...levelOf(1),delivery:unread}],minimum:20});
 assert.equal(run.levels[0].verdict,'inconclusive');
 assert.equal(run.highestPassed,null);
 assert.deepEqual(run.firstUnmet,{level:1,journey:null,stage:'delivery',label:'Exactly-once delivery, audience and order',p95:null,target:null,verdict:'inconclusive',
  why:'not verified: Engine\'s Engine read of omar-own: the Engine\'s session s-1 answered 503'});
 // A reader's page not had is missing too, whatever the Engine stored.
 assert.equal(evidence({page:'missing'}).verdict,'inconclusive');
 // A read that answered and holds none of it is evidence: the message and its reply are lost there.
 const empty=evidence({engine:'empty'});
 assert.equal(empty.verdict,'fail');
 assert.deepEqual(empty.faults.map(fault=>`${fault.kind} ${fault.viewer} ${fault.detail}`),['lost Engine not drawn','lost Engine its reply not drawn']);
 assert.equal(evidence({page:'empty'}).verdict,'fail');
 // A verified fault fails beside missing evidence: the stored reply twice while Omar's page was not had.
 const both=deliveryEvidence({conversations:[{id:'omar-own',readers:['omar','Engine']}],sent:[{marker:'ml-000000e1',conversation:'omar-own'}],
  views:[{viewer:'Engine',conversation:'omar-own',rows:[person(said('ml-000000e1')),agent('done ml-000000e1'),agent('done ml-000000e1')]}],
  missing:[{viewer:'omar',conversation:'omar-own',source:'page',reason:'their own Conversation answered 502'}]});
 assert.equal(both.verdict,'fail');
 const failed=runReport({levels:[{...levelOf(1),delivery:both}],minimum:20});
 assert.equal(failed.levels[0].verdict,'fail');
 assert.equal(failed.firstUnmet.verdict,'fail');
 assert.equal(failed.firstUnmet.why,'1 duplicated');
 assert.deepEqual(failed.levels[0].reasons.map(reason=>reason.verdict),['fail','inconclusive']);
 // Misrouted and out of order, seen by the workload itself, fail as well beside a missing read.
 const seen=deliveryEvidence({conversations:[],sent:[],views:[],missing:[{viewer:'Engine',conversation:'c',source:'engine',reason:'503'}],seen:[{kind:'misrouted',marker:'',viewer:'nour',conversation:'omar-own',detail:'3 rows drawn'}]});
 assert.equal(seen.verdict,'fail');
 // A view read only in part (its read never settled, or its history not read to the start, CodeRabbit on #3221): what it
 // lacks is no loss, so a reply it does not show leaves the level inconclusive; a row it drew twice still fails it.
 const part={conversations:[{id:'omar-own',readers:['omar','Engine']}],sent:[{marker:'ml-000000f1',conversation:'omar-own'}],
  missing:[{viewer:'omar',conversation:'omar-own',source:'page',reason:'its history was not read back to its start'}]};
 const short=deliveryEvidence({...part,views:[],partial:[{viewer:'omar',conversation:'omar-own',rows:[person(said('ml-000000f1'))]}]});
 assert.equal(short.verdict,'inconclusive');
 assert.deepEqual(short.faults,[]);
 const twice=deliveryEvidence({...part,views:[],partial:[{viewer:'omar',conversation:'omar-own',rows:[person(said('ml-000000f1')),person(said('ml-000000f1'))]}]});
 assert.equal(twice.verdict,'fail');
 assert.deepEqual(twice.faults.map(fault=>`${fault.kind} ${fault.detail}`),['duplicated drawn 2 times']);
 // A reply drawn above its own message, another marker not drawn at all: out of order fails, the absent one proves nothing.
 const pair={...part,sent:[...part.sent,{marker:'ml-000000f2',conversation:'omar-own'}]};
 const turned=deliveryEvidence({...pair,views:[],partial:[{viewer:'omar',conversation:'omar-own',rows:[agent('done ml-000000f1'),person(said('ml-000000f1'))]}]});
 assert.equal(turned.verdict,'fail');
 assert.deepEqual(turned.faults.map(fault=>`${fault.kind} ${fault.marker} ${fault.detail}`),['disordered ml-000000f1 its reply drawn before it']);
 // A level with no delivery evidence taken at all (not started) is inconclusive too.
 assert.equal(runReport({levels:[{level:1,samples:levelOf(1).samples}],minimum:20}).levels[0].verdict,'inconclusive');
});

test('from the workload\'s evidence to the written report: complete and correct passes, and the human and machine reports agree',()=>{
 const control=evidence();
 assert.equal(control.verdict,'verified');
 // Level 1 complete and correct; level 3 the private counterexample; level 6 passes on its own, above a failed level.
 const run=runReport({levels:[{...levelOf(1),delivery:control},{...opens({team:twenty,private:slowPrivate}),level:3,delivery:control},{...levelOf(6),delivery:control}],minimum:20});
 assert.deepEqual(run.levels.map(level=>level.verdict),['pass','fail','pass']);
 assert.equal(run.highestPassed,1);
 const text=markdown(run);
 for(const level of run.levels) assert.match(text,new RegExp(`^## ${level.level} Members? at once: ${level.verdict}$`,'m'));
 assert.match(text,/^Highest level that passed, with every level below it: \*\*1 Member\*\*$/m);
 assert.match(text,new RegExp(`^First condition unmet: \\*\\*3 Members, ${run.firstUnmet.label}\\*\\* \\(fail\\): ${run.firstUnmet.why}$`,'m'));
 assert.match(text,/^- delivery: verified: every message and reply drawn once/m);
 // The same level with the Engine read missing: inconclusive in both reports, and it certifies no level above it.
 const unread=runReport({levels:[{...levelOf(1),delivery:evidence({engine:'missing'})},{...levelOf(3),delivery:control}],minimum:20});
 assert.deepEqual(unread.levels.map(level=>level.verdict),['inconclusive','pass']);
 assert.equal(unread.highestPassed,null);
 const written=markdown(unread);
 assert.match(written,/^## 1 Member at once: inconclusive$/m);
 assert.match(written,/^Highest level that passed, with every level below it: \*\*none\*\*$/m);
 assert.match(written,/^- delivery: not verified \(inconclusive, no loss proven\): Engine's Engine read of omar-own: the Engine's session s-1 answered 503$/m);
 // The comparison agrees with both: level 1 before passed, after inconclusive.
 assert.deepEqual(compare(run,unread).levels.slice(0,2),[{level:1,before:{verdict:'pass',comparable:true},after:{verdict:'inconclusive',comparable:true}},{level:3,before:{verdict:'fail',comparable:true},after:{verdict:'pass',comparable:true}}]);
});

test('an archived report is judged again journey by journey from its samples, its measurements untouched, and never upgraded',()=>{
 const archived=JSON.parse(readFileSync(new URL('../docs/measurements/member-load/fake-baseline.json',import.meta.url),'utf8'));
 const kept=structuredClone(archived);
 const again=replay(archived);
 assert.deepEqual(archived,kept);
 assert.equal(again.comparable,false);
 assert.match(again.limits[0],/its delivery is not verified/);
 // Timing alone does not flip: 1 Member's journeys pass, 3 Members' private Conversation misses First visible real messages.
 assert.deepEqual(again.levels.map(level=>[level.journeys.team.verdict,level.journeys.private.verdict]),[['pass','pass'],['pass','fail']]);
 assert.equal(again.levels[1].journeys.private.stages.messages.p95,1534);
 assert.equal(again.levels[1].journeys.team.stages.messages.p95,339);
 // The level it passed is inconclusive here, its delivery not recorded, and the level it failed still fails.
 assert.deepEqual(again.levels.map(level=>level.verdict),['inconclusive','fail']);
 assert.equal(again.highestPassed,null);
 const rows=compare(archived,runReport({levels:[levelOf(1),levelOf(3)],minimum:20}));
 assert.deepEqual(rows.levels[0],{level:1,before:{verdict:'inconclusive',comparable:false},after:{verdict:'pass',comparable:true}});
 assert.match(compareMarkdown(archived,runReport({levels:[levelOf(1)],minimum:20})),/^\| 1 \| inconclusive \(not comparable\) \| pass \|$/m);
 // A report of this format is answered as it is.
 const now=runReport({levels:[levelOf(1)],minimum:20});
 assert.equal(replay(now).levels,now.levels);
 // One replayed already keeps what it says of itself (CodeRabbit on #3221): compared again, it is still not comparable.
 assert.deepEqual(compare(again,now).levels[0].before,{verdict:'inconclusive',comparable:false});
 assert.deepEqual(compare(again,now).limits,compare(archived,now).limits);
 // What an old check called lost may be a page that never finished its read: a note, never a verified fault; a row it saw
 // drawn twice still fails the level.
 const old=fault=>({...structuredClone(archived),levels:archived.levels.map(level=>({...level,faults:[{kind:fault,marker:'ml-00000001',viewer:'omar',conversation:'c',detail:'x'}]}))});
 const lost=replay(old('lost'));
 assert.equal(lost.levels[0].verdict,'inconclusive');
 assert.deepEqual(lost.levels[0].delivery.faults,[]);
 assert.match(lost.levels[0].delivery.missing.at(-1).reason,/1 lost by its own check/);
 assert.equal(replay(old('duplicated')).levels[0].verdict,'fail');
});
