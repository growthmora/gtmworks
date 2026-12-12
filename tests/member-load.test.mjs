import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compare, compareMarkdown, levelReport, markdown, runReport, stages as stageList } from './member-load/measure.mjs';
import { deliveryFaults } from './member-load/delivery.mjs';
import { ramp, stopReason } from './member-load/guard.mjs';

// #3080: the measured report of simultaneous Members, judged from the samples the browser workload took
// (tests/member-load.spec.ts). The numbers here are worked by hand, never by the module's own sums.
const ok=(stage,ms,extra={})=>({stage,ms,state:'ok',kind:'private',cold:false,mode:'live',...extra});

test('a stage reports its nearest-rank p50 and p95 over the samples measured, and passes under its target',()=>{
 // 20 opens: 100, 110, …, 290 ms. Nearest rank: p50 is the 10th (190), p95 the 19th (280).
 const samples=Array.from({length:20},(_,at)=>ok('firstByte',100+10*at));
 const {stages}=levelReport({level:1,samples});
 assert.equal(stages.firstByte.measured,20);
 assert.equal(stages.firstByte.p50,190);
 assert.equal(stages.firstByte.p95,280);
 assert.equal(stages.firstByte.target,1000);
 assert.equal(stages.firstByte.verdict,'pass');
});

test('a stage with nothing measured is unavailable, never zero, and a timed-out or failed sample fails it whatever its p95',()=>{
 const missing=levelReport({level:1,samples:[{stage:'messages',ms:null,state:'unavailable',kind:'team'}]}).stages.messages;
 assert.equal(missing.measured,0);
 assert.equal(missing.p50,null);
 assert.equal(missing.p95,null);
 assert.equal(missing.unavailable,1);
 assert.equal(missing.verdict,'unavailable');
 // A Stage nobody sampled at all is unavailable too.
 assert.equal(levelReport({level:1,samples:[]}).stages.details.verdict,'unavailable');
 // 19 fast draws and one that never came: the p95 of the 19 is fast, yet the stage fails, naming the one timed out.
 const late=levelReport({level:3,samples:[...Array.from({length:19},()=>ok('ownDrawn',50)),{stage:'ownDrawn',ms:null,state:'timedOut',kind:'private'}]}).stages.ownDrawn;
 assert.equal(late.p95,50);
 assert.equal(late.timedOut,1);
 assert.equal(late.verdict,'fail');
 const failed=levelReport({level:3,samples:[ok('replyDrawn',20),{stage:'replyDrawn',ms:null,state:'failed',kind:'private'}]}).stages.replyDrawn;
 assert.equal(failed.failed,1);
 assert.equal(failed.verdict,'fail');
});

test('the Turn\'s start and the model\'s time are reported with no target and never judged',()=>{
 const {stages}=levelReport({level:1,samples:[ok('turnStart',4000),ok('model',9000)]});
 assert.equal(stages.turnStart.target,null);
 assert.equal(stages.turnStart.p95,4000);
 assert.equal(stages.turnStart.verdict,'reported');
 assert.equal(stages.model.verdict,'reported');
 // The model's time not read at all: unavailable, never 0, and still no reason for its level not to pass.
 const unread=levelReport({level:1,samples:[{stage:'model',ms:null,state:'unavailable',kind:'private'}]}).stages.model;
 assert.equal(unread.p95,null);
 assert.equal(unread.verdict,'unavailable');
 const run=runReport({levels:[{...levelOf(1),samples:[...levelOf(1).samples.filter(sample=>sample.stage!=='model'),{stage:'model',ms:null,state:'unavailable',kind:'private'}]}],minimum:20});
 assert.equal(run.levels[0].stages.model.verdict,'unavailable');
 assert.equal(run.highestPassed,1);
});

test('the time from opening a Conversation until Send can be pressed is reported beside the Agent details, with no target',()=>{
 const {stages}=levelReport({level:1,samples:[ok('ready',38000)]});
 assert.equal(stageList.find(stage=>stage.key==='ready')?.label,'Open to Send pressable');
 assert.equal(stages.ready.target,null);
 assert.equal(stages.ready.p95,38000);
 assert.equal(stages.ready.verdict,'reported');
 assert.deepEqual(Object.keys(stages).slice(2,5),['details','ready','ownDrawn']);
});

test('a Turn start that never came fails its stage though no target is set, and the delayed-read recovery samples are listed apart, not judged',()=>{
 const missing=levelReport({level:1,samples:[ok('turnStart',300),{stage:'turnStart',ms:null,state:'timedOut',kind:'private'}]}).stages.turnStart;
 assert.equal(missing.verdict,'fail');
 // The one read the workload holds back on purpose (the recovery check) took 5 s; the stage is judged on the others.
 const {stages}=levelReport({level:1,samples:[ok('messages',300),ok('messages',5000,{delayed:true})]});
 assert.equal(stages.messages.p95,300);
 assert.equal(stages.messages.delayed,1);
 assert.equal(stages.messages.verdict,'pass');
});

// A level whose every stage was measured `count` times at `ms`, with `slow` taking another time.
const levelOf=(level,{count=20,ms=100,slow={},faults=[],stopped=null}={})=>({level,samples:['firstByte','messages','details','ownDrawn','turnStart','model','replyDrawn']
 .flatMap(stage=>Array.from({length:count},()=>ok(stage,slow[stage]??ms))),faults,stopped});

test('the run names the highest level that passed and the first target unmet, a level failing on its p95',()=>{
 // One Member passes; three Members draw their own message in 240 ms at p95, past its 200 ms.
 const run=runReport({levels:[levelOf(1),levelOf(3,{slow:{ownDrawn:240}})],minimum:20});
 assert.deepEqual(run.levels.map(level=>level.passed),[true,false]);
 assert.equal(run.highestPassed,1);
 assert.deepEqual(run.firstUnmet,{level:3,stage:'ownDrawn',label:'Send to own message drawn',p95:240,target:200,why:'p95 240 ms is not under 200 ms'});
});

test('a level with fewer measured samples than asked, a stop, or lost work does not pass, and says why',()=>{
 const short=runReport({levels:[levelOf(1,{count:5})],minimum:20});
 assert.equal(short.levels[0].passed,false);
 assert.equal(short.highestPassed,null);
 assert.equal(short.firstUnmet.why,'5 measured of the 20 asked');
 const stopped=runReport({levels:[levelOf(1),levelOf(3,{count:4,stopped:'3 errors, past the 2 allowed'})],minimum:20});
 assert.equal(stopped.highestPassed,1);
 assert.equal(stopped.levels[1].stopped,'3 errors, past the 2 allowed');
 assert.equal(stopped.firstUnmet.why,'stopped: 3 errors, past the 2 allowed');
 const lost=runReport({levels:[levelOf(1,{faults:[{kind:'duplicated',marker:'m-1',viewer:'omar',conversation:'private'}]})],minimum:20});
 assert.equal(lost.levels[0].passed,false);
 assert.deepEqual(lost.firstUnmet,{level:1,stage:'delivery',label:'Exactly-once delivery, audience and order',p95:null,target:null,why:'1 duplicated'});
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
 const rows=compare(before,after);
 assert.deepEqual(rows.find(row=>row.level===1&&row.stage==='ownDrawn'),{level:1,stage:'ownDrawn',label:'Send to own message drawn',before:{p50:100,p95:100,verdict:'pass'},after:{p50:150,p95:150,verdict:'pass'},p95Change:50});
 assert.deepEqual(rows.find(row=>row.level===3&&row.stage==='ownDrawn'),{level:3,stage:'ownDrawn',label:'Send to own message drawn',before:{p50:240,p95:240,verdict:'fail'},after:null,p95Change:null});
 const text=compareMarkdown(before,after);
 assert.match(text,/^\| 3 \| Send to own message drawn \| 240 ms \(fail\) \| unavailable \| unavailable \|$/m);
 assert.match(text,/^\| 1 \| Send to own message drawn \| 100 ms \(pass\) \| 150 ms \(pass\) \| \+50 ms \|$/m);
});

test('the written report shows each stage\'s numbers, a missing one as unavailable, and the run\'s verdict',()=>{
 const run=runReport({levels:[levelOf(1,{count:20}),{level:3,samples:[{stage:'details',ms:null,state:'unavailable',kind:'private'}],faults:[],stopped:null}],minimum:20});
 const text=markdown({...run,environment:{date:'2026-12-12',engine:'fake',version:'abc1234'}});
 assert.match(text,/^\| First byte \| 20 \| 20 \| 100 ms \| 100 ms \| < 1000 ms \| 0 \| 0 \| 0 \| pass \|$/m);
 assert.match(text,/^\| Agent details \| 1 \| 0 \| unavailable \| unavailable \| < 1000 ms \| 0 \| 0 \| 1 \| unavailable \|$/m);
 assert.match(text,/^\| Model time \| 20 \| 20 \| 100 ms \| 100 ms \| none set \| 0 \| 0 \| 0 \| reported \|$/m);
 assert.match(text,/Highest level that passed: \*\*1 Member\*\*/);
 assert.match(text,/First target unmet: \*\*3 Members, First byte\*\*: unavailable/);
});
