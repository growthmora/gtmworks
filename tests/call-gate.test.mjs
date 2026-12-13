import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, recordReads, withDriver } from './engine-records.mjs';
import { enginePass, engineOf } from '../lib/company-engine.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { partQueue } from '../lib/settings-part-queue.mjs';
import { callLimit } from '../lib/engine/transport.mjs';
import { profileCallsAtOnce } from '../lib/call-gate.mjs';
import { readCompanyApps, readCompanyUsage, readCompaniesUsage, testCompanyApp } from '../lib/company-apps.mjs';
import { readCompanyLearning } from '../lib/company-learning.mjs';
import { readCompanyRoutines } from '../lib/agent-routines.mjs';

// #899: one Settings read reads its Agents' profiles a few Engine calls at a time, so a Company of many Agents never has
// one request hold more than `profileCallsAtOnce` of its own calls open, and a page of four such requests leaves the
// listener room for chats and Runs. A fake Engine holds each call open a while and counts how many are open at once.
const companies=['10000000-0000-0000-0000-000000000991','10000000-0000-0000-0000-000000000992'];
const hold=20;
const agentId=(company,n)=>`3a000000-0000-0000-${company.slice(-4)}-${String(n).padStart(12,'0')}`;
// Twenty Agents: the main one on the Company's profile, nineteen on their own.
const agentsOf=company=>Array.from({length:20},(_,n)=>({agent:agentId(company,n),name:`Agent ${n}`,connection:`f0000000-0000-0000-0000-${String(n).padStart(12,'0')}`,
 profile:n===0?companyProfile(company):`ag-${agentId(company,n).replaceAll('-','')}`,main:n===0,own:true}));
const db=company=>({rpc:async(name,args)=>{
 if(name==='company_app_agents') return {data:agentsOf(args.c),error:null};
 if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c),profiles:[]}],error:null};
 if(name==='can_manage_company') return {data:true,error:null};
 return {data:null,error:{message:`unexpected ${name}`}};
},from:table=>{ throw new Error(`no table is read: ${table}`); },company});
const CALLS={appsRead:'apps.read',appsTest:'apps.test',usage:'sessions.usage',routines:'routines.read',schema:'config.schema',defaults:'config.defaults',
 config:'config.read',models:'models.ofProfiles',skills:'skills.read',learned:'skills.learned'};
// Each call is held open `hold` ms. `listener` stands for the transport's own limit on one listener, when given.
function fakeEngine({listener}={}) {
 let open=0; let most=0; let calls=0;
 const turn=listener?partQueue(listener):(/** @type {(read:()=>Promise<any>)=>Promise<any>} */ read=>read());
 const held=answer=>(connection,...args)=>turn(async()=>{
  calls++; open++; most=Math.max(most,open);
  await new Promise(resolve=>setTimeout(resolve,hold));
  open--; return typeof answer==='function'?answer(connection,...args):answer;
 });
 const stub={
  appsRead:held({state:'found',apps:[{key:'klaviyo',name:'Klaviyo',mark:'',source:'catalogue',auth:'oauth',installed:true,state:'checking'}]}),
  appsTest:held({state:'connected'}),
  usage:held(connection=>({input:connection.profile.length,output:1,sessions:1,models:[]})),
  routines:held({state:'found',routines:[]}),
  schema:held({state:'found',schema:{fields:{}}}),
  defaults:held({state:'found',config:{}}),
  config:held({state:'found',config:{}}),
  models:held({state:'found',models:{}}),
  skills:held({state:'found',skills:[]}),
  learned:held({state:'found',learned:[]}),
 };
 return {stub,most:()=>most,calls:()=>calls,reset:()=>{ most=0; calls=0; }};
}
const parts={
 apps:company=>readCompanyApps(db(company),{company,test:false}),
 appTest:company=>testCompanyApp(db(company),{company,app:'klaviyo'}),
 usage:company=>readCompanyUsage(db(company),{company,days:7}),
 learning:company=>readCompanyLearning(db(company),{company}),
 routines:company=>readCompanyRoutines(db(company),{company}),
};

test('one read of each Engine-backed part never holds more than a few of its own calls open, however many Agents', async () => {
 assert.ok(profileCallsAtOnce>=1&&profileCallsAtOnce<=3);
 for(const company of companies) engineRecord(company,{address:'http://127.0.0.1:9'});
 const engine=fakeEngine();
 for(const [name,read] of Object.entries(parts)) {
  engine.reset();
  const answer=await withDriver(CALLS,engine.stub,()=>read(companies[0]));
  assert.ok(answer,`${name} answers`);
  assert.ok(engine.calls()>=20,`${name} reads every profile`);
  assert.ok(engine.most()<=profileCallsAtOnce,`${name} held ${engine.most()} calls open at once`);
 }
 // Usage across every Company the reader manages shares one limit, never one per Company.
 engine.reset();
 const usage=await withDriver(CALLS,engine.stub,()=>readCompaniesUsage(db(companies[0]),{companies,days:7}));
 assert.equal(usage.length,2);
 assert.equal(engine.calls(),40);
 assert.ok(engine.most()<=profileCallsAtOnce,`usage across Companies held ${engine.most()} calls open at once`);
});

test('the rows read a few at a time are the ones each profile answers, in the Agents\' order, and an unanswered profile stays unknown', async () => {
 const company=companies[0];
 engineRecord(company,{address:'http://127.0.0.1:9'});
 const engine=fakeEngine();
 const silent=agentsOf(company)[7].profile;
 const stub={...engine.stub,
  usage:(connection,...args)=>connection.profile===silent?Promise.resolve({input:null,output:null,sessions:null,models:null}):engine.stub.usage(connection,...args),
  routines:(connection,...args)=>connection.profile===silent?Promise.resolve({state:'unreachable',routines:null}):engine.stub.routines(connection,...args)};
 const usage=await withDriver(CALLS,stub,()=>readCompanyUsage(db(company),{company,days:7}));
 assert.deepEqual(usage?.map(row=>[row.agents[0].name,row.input]),agentsOf(company).map(({name,profile})=>[name,profile===silent?null:profile.length]));
 const routines=await withDriver(CALLS,stub,()=>readCompanyRoutines(db(company),{company}));
 assert.deepEqual(routines.agents?.map(row=>[row.name,row.state]),agentsOf(company).map(({name,profile})=>[name,profile===silent?'unreachable':'found']));
});

test('a Settings page of twenty Agents still loads every part within twice the least time the listener allowed before', async t => {
 const company=companies[0];
 engineRecord(company,{address:'http://127.0.0.1:9'});
 // The record is read once on the real clock, inside a pass that keeps it for the whole page (#3257): read over
 // loopback HTTP inside the mocked rounds, a slow read would be counted as held rounds the gates never took.
 // A request keeps its record two seconds (`keptFor`), which the mocked clock passes after ~100 rounds; this test times
 // the call gates, not that cache, so the pass holds the record for the whole page.
 await enginePass(async()=>{
  assert.ok(await engineOf(company),'the Company has its Engine record');
  const reads=recordReads();
  // The page is timed in held rounds, not by the wall clock (#3246): under mock timers the clock moves `hold` ms at a time,
  // once every call the gates let through has started, so a loaded runner cannot slow the page and a gate that sends its
  // calls one wave too many still does.
  t.mock.timers.enable({apis:['setTimeout','Date']});
  // The listener takes `callLimit` calls at once, as the transport does; four parts are read at once, as the browser does.
  const engine=fakeEngine({listener:callLimit});
  const started=Date.now();
  const page=partQueue(4);
  let settled=false;
  const loading=withDriver(CALLS,engine.stub,()=>Promise.all(Object.values(parts).map(read=>page(()=>read(company)))))
   .finally(()=>{ settled=true; });
  // setImmediate is not mocked: each turn lets every microtask the last step queued run before the clock moves; one turn
  // is enough while the page awaits only promises, and the other four are a margin (a late call only makes `took` larger).
  const drain=async()=>{ for(let turn=0;turn<5;turn++) await new Promise(resolve=>setImmediate(resolve)); };
  for(let round=0;!settled&&round<1000;round++) { await drain(); if(!settled) t.mock.timers.tick(hold); }
  // A page that never settles fails here rather than waiting on a mocked timer nobody moves.
  assert.ok(settled,'the page settles within 1000 held rounds');
  const answers=await loading;
  const took=Date.now()-started;
  assert.equal(recordReads(),reads,'the page reads no Engine record while the clock is mocked');
  assert.ok(answers.every(Boolean),'every part loads');
  // Before #899 every call was sent at once and only the listener held them back: no page could load faster than this.
  const before=Math.ceil(engine.calls()/callLimit)*hold;
  assert.ok(took<=2*before,`the page took ${took} ms against ${before} ms before`);
 });
});
