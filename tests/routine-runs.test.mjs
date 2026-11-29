import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { readCompanyRoutines, refreshCompanyRoutines } from '../lib/routine-runs.mjs';
import { beginRoutinesRead, endRoutinesRead, forgetRunningRoutines, heldRoutines } from '../lib/running-routines.mjs';
import { createRoutine, readRunningRoutines } from '../lib/engine/routines.mjs';

// A running Routine is its Agent's work (#699, #1035): the Engine runs it and gtmworks keeps no copy, so the web server
// reads which Routines each Agent's profile of a Company runs now, through the read the worker's loop used until #1035
// (routine_agents, then the Engine's own list per profile), and holds the answer in memory; the sidebar's poll answers
// with what is held and asks for a read behind it.
const company='10000000-0000-0000-0000-000000000001';
const other='10000000-0000-0000-0000-000000000002';
const [lead,ads,twin,stranger]=['3a000000-0000-0000-0000-000000000001','3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000012','3a000000-0000-0000-0000-000000000021'];
const hex=id=>id.replaceAll('-','');
const leadProfile=`ag-${hex(lead)}`, adsProfile=`ag-${hex(ads)}`, otherProfile=`ag-${hex(stranger)}`;
const install=fake=>({address:fake.address,profile:'default',key:'test-only-key'});
const at=(fake,profile)=>({...install(fake),profile});
const profileOn=(fake,name)=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
// The Company's Engine, as its record names it.
async function engine() { const fake=await engineServing(company); profileOn(fake,leadProfile); profileOn(fake,adsProfile); return fake; }
// A run of the Routine the Engine is still running: a cron session with no end, listed as active.
const running=(fake,profile,routine,startedAt)=>fake.settings.sessions.set(`cron_${routine.id}_${startedAt.getTime()}`,{profile,started_at:startedAt.getTime()/1000,active:true,messages:[]});
const ended=(fake,profile,routine,startedAt)=>fake.settings.sessions.set(`cron_${routine.id}_${startedAt.getTime()}`,{profile,started_at:startedAt.getTime()/1000,ended_at:startedAt.getTime()/1000+1,messages:[]});

// The web server's database: every Agent on a profile of its own (routine_agents), read a page at a time.
function service({agents=[
 {company_id:company,agent_id:lead,profile:leadProfile},
 {company_id:company,agent_id:ads,profile:adsProfile},
 {company_id:company,agent_id:twin,profile:adsProfile},
 {company_id:other,agent_id:stranger,profile:otherProfile},
]}={}) {
 const db={pages:[],rpc:(name)=>{
  if(name!=='routine_agents') throw new Error(`unexpected ${name}`);
  return {range:async(from,to)=>{ db.pages.push([from,to]); return db.agentsFail?{data:null,error:{message:'agents refused'}}
   :{data:(db.many??agents).slice(from,to+1),error:null}; }};
 }};
 return db;
}

test('the Engine names each Routine of a profile it runs now, with its run\'s start, and none it has finished', async () => {
 const fake=await engine();
 try {
  const {routine:busy}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  const {routine:done}=await createRoutine(at(fake,adsProfile),{name:'Report',prompt:'Write the report',schedule:'0 9 * * *'});
  const startedAt=new Date(Date.now()-60_000);
  ended(fake,adsProfile,busy,new Date(Date.now()-3_600_000));
  running(fake,adsProfile,busy,startedAt);
  ended(fake,adsProfile,done,new Date(Date.now()-120_000));
  assert.deepEqual(await readRunningRoutines(at(fake,adsProfile)),{state:'found',running:[{id:busy.id,startedAt:startedAt.toISOString()}]});
  assert.deepEqual(await readRunningRoutines(at(fake,leadProfile)),{state:'found',running:[]},'another profile runs none of them');
 } finally { await fake.close(); }
});

test('the web read names what each Agent\'s own profile runs now, once for a profile two Agents share, and nothing another Company runs', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  const startedAt=new Date(Date.now()-60_000);
  running(fake,adsProfile,routine,startedAt);
  const db=service();
  assert.deepEqual(await readCompanyRoutines(company,{db}),{[ads]:[{routine_id:routine.id,started_at:startedAt.toISOString()}]});
  // The run ends: the next read names no Routine.
  fake.settings.sessions.get(`cron_${routine.id}_${startedAt.getTime()}`).active=false;
  assert.deepEqual(await readCompanyRoutines(company,{db}),{});
 } finally { await fake.close(); }
});

test('a run the Engine still lists as active hours after it started is not counted, so a run it lost never holds its Agent working', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-7*3_600_000));
  assert.deepEqual(await readCompanyRoutines(company,{db:service()}),{});
 } finally { await fake.close(); }
});

test('a profile or Company the Engine did not answer for is left out, and a list the database did not give fails the read', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  fake.settings.managedFail=(method,path)=>path.startsWith('/api/cron/jobs')&&path.includes(adsProfile)?500:null;
  assert.deepEqual(await readCompanyRoutines(company,{db:service()}),{},'a profile the Engine refused keeps nothing');
  fake.settings.managedFail=null;
  engineRecord(company,null);
  assert.deepEqual(await readCompanyRoutines(company,{db:service()}),{},'a Company with no Engine keeps nothing');
  engineRecord(company,fake);
  const db=service(); db.agentsFail=true;
  await assert.rejects(readCompanyRoutines(company,{db}),/agents refused/,'a list the database did not give fails the read');
 } finally { await fake.close(); }
});

test('an install with more than 1,000 Agents is read a page at a time, so no Agent is left out', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  const db=service();
  // 1,000 Agents on profiles of no Engine record, then the Company's two: they come on the second page.
  db.many=[...Array.from({length:1000},(_,n)=>({company_id:'10000000-0000-0000-0000-00000000f'+String(n).padStart(3,'0'),agent_id:lead,profile:`ag-${String(n).padStart(32,'0')}`})),
   {company_id:company,agent_id:lead,profile:leadProfile},{company_id:company,agent_id:ads,profile:adsProfile}];
  await readCompanyRoutines(company,{db});
  assert.deepEqual(db.pages,[[0,999],[1000,1999]]);
 } finally { await fake.close(); }
});

test('a poll\'s read is held, and a second poll within 15 seconds asks the Engine nothing', async () => {
 const fake=await engine();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Leads',prompt:'Check the leads',schedule:'*/15 * * * *'});
  running(fake,adsProfile,routine,new Date(Date.now()-60_000));
  forgetRunningRoutines();
  await refreshCompanyRoutines(company,{db:service()});
  assert.deepEqual(Object.keys(heldRoutines(company)),[ads],'the read is held for the poll that asked for it');
  const reads=fake.settings.managed.filter(request=>String(request.path).startsWith('/api/cron/jobs')).length;
  await refreshCompanyRoutines(company,{db:service()});
  assert.equal(fake.settings.managed.filter(request=>String(request.path).startsWith('/api/cron/jobs')).length,reads,'no second read while the answer is fresh');
 } finally { await fake.close(); }
});

test('the answer held is no Routine once two minutes old, and a read is asked for once per 15 seconds and one at a time', () => {
 forgetRunningRoutines();
 const now=1_000_000;
 assert.equal(beginRoutinesRead('co-held',now),true,'the first poll asks for a read');
 assert.equal(beginRoutinesRead('co-held',now+1),false,'one read at a time');
 endRoutinesRead('co-held',{a1:[{routine_id:'abc123',started_at:'2026-11-30T10:00:00Z'}]},now);
 assert.deepEqual(Object.keys(heldRoutines('co-held',now+119_999)),['a1']);
 assert.equal(beginRoutinesRead('co-held',now+5_000),false,'not asked again while the answer is fresh');
 assert.deepEqual(heldRoutines('co-held',now+120_000),{},'an answer older than two minutes counts as no Routine running');
 assert.equal(beginRoutinesRead('co-held',now+15_000),true,'an answer 15 seconds old is read again');
 endRoutinesRead('co-held',null,now+16_000);
 assert.deepEqual(heldRoutines('co-held',now+20_000),{a1:[{routine_id:'abc123',started_at:'2026-11-30T10:00:00Z'}]},'a read that failed keeps the last answer');
 assert.deepEqual(heldRoutines('co-held',now+120_000),{},'which ages out');
});
