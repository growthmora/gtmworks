import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { createRoutine, readRoutineRuns, readRoutines } from '../lib/engine/routines.mjs';
import { changeAgentRoutine, readAgentRoutines, readCompanyRoutines } from '../lib/agent-routines.mjs';

// #5424: what a Routine starts after, as gtmworks reads it from its plugin in the Engine and shows it to each reader. The plugin's
// own side is plugin-routine-after.test.mjs.
const company='10000000-0000-0000-0000-000000000001';
const ids={ads:'3a000000-0000-0000-0000-000000005424',nora:'3b000000-0000-0000-0000-000000005424',omar:'3c000000-0000-0000-0000-000000005424'};
const profileOf=(/** @type {string} */ id)=>`ag-${id.replaceAll('-','')}`;
const profile=profileOf(ids.ads); const epoch=(/** @type {string} */ iso)=>Date.parse(iso)/1000;
const at=(/** @type {any} */ fake)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'});
/** The signed-in person's session: the Agents they see, as the Company names them. @param {(keyof typeof ids)[]} seen */
const reader=(...seen)=>({rpc:async(/** @type {string} */ name)=>name==='company_app_agents'
 ?{data:seen.map(one=>({agent:ids[one],name:one.toUpperCase(),main:false,profile:profileOf(ids[one]),own:true,connection:'e0000000-0000-0000-0000-000000005424'})),error:null}:{data:null,error:null}});
async function engine() {
 const fake=await engineServing(company);
 for(const id of Object.values(ids)) fake.settings.profiles.set(profileOf(id),{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 const {routine}=/** @type {any} */(await createRoutine(at(fake),{name:'Daily plan',prompt:'Plan the day',schedule:'0 10 * * *'}));
 const job=fake.settings.cron.get(profile).find((/** @type {any} */ each)=>each.id===routine.id);
 Object.assign(job,{script:`gtmworks-after-${routine.id}.py`,last_run_at:'2026-12-26T08:00:00+00:00',last_status:'ok'});
 const row={job:routine.id,slept:true,ran_at:epoch('2026-12-26T06:41:00Z'),ran_as:'completed',sources:[
  {profile:profileOf(ids.nora),job:'a1a1a1',agent:'Nora in the Engine',name:'Ad spend',state:'done',at:epoch('2026-12-26T06:00:00Z'),good:epoch('2026-12-26T06:00:00Z'),removed:false},
  {profile:profileOf(ids.omar),job:'b2b2b2',agent:'Omar in the Engine',name:'Payroll check',state:'failed',at:epoch('2026-12-26T06:30:00Z'),good:null,removed:false},
  {profile:`ag-${'d'.repeat(32)}`,job:'c3c3c3',agent:'Gone one',name:'Old report',state:'gone',at:null,good:epoch('2026-12-20T06:00:00Z'),removed:true}]};
 fake.settings.starts.set(routine.id,row);
 return {fake,routine,job,row};
}

test('the row holds how each source stands and the Routine\'s own last run, and never says that it runs a script on the engine',async()=>{
 const {fake,routine,job,row}=await engine();
 try {
  const only=async()=>/** @type {any} */((await readRoutines(at(fake))).routines)[0];
  const read=await only();
  assert.equal(read.options.onEngineDisk,false); assert.equal(read.look,null);
  assert.deepEqual([read.startsAfter.state,read.startsAfter.sources.map((/** @type {any} */ one)=>[one.name,one.state,one.at,one.goodAt])],['found',
   [['Ad spend','done','2026-12-26T06:00:00.000Z','2026-12-26T06:00:00.000Z'],['Payroll check','failed','2026-12-26T06:30:00.000Z',null],['Old report','gone',null,'2026-12-20T06:00:00.000Z']]]);
  // Its own time came at 08:00 and woke nobody, as the day's run had been made at 06:41.
  assert.deepEqual([read.lastRunAt,read.lastStatus],['2026-12-26T06:41:00.000Z','ok']);
  row.ran_as='failed'; assert.equal((await only()).lastStatus,'failed');
  row.slept=false; assert.deepEqual([(await only()).lastRunAt,(await only()).lastStatus],['2026-12-26T08:00:00.000Z','ok']);
  // Not read: that it waits, and no last run in place of one not known.
  fake.settings.starts.clear(); const unread=await only(); assert.deepEqual([unread.startsAfter,unread.lastRunAt,unread.lastStatus,unread.options.onEngineDisk],[{state:'unread'},null,null,false]);
  job.script='mine.py'; assert.deepEqual([(await only()).startsAfter,(await only()).options.onEngineDisk],[null,true]);
  job.script=`gtmworks-after-${routine.id}.py`; fake.settings.managementRequests.length=0; await readRoutineRuns(at(fake),{id:routine.id});
  assert.ok(fake.settings.managementRequests.some((/** @type {any} */ {path})=>String(path).includes('routine-runs')&&String(path).endsWith('&looks=true')),'a fire that woke nobody is no run');
 } finally { await fake.close(); }
});

test('a source of an Agent the reader does not see is another Agent\'s Routine, with nothing of it told, wherever a Routine is answered',async()=>{
 const {fake,routine}=await engine();
 try {
  const all=await readAgentRoutines(reader('ads','nora','omar'),{company,agent:ids.ads}); const some=reader('ads','nora');
  const sources=(/** @type {any} */ one)=>one.startsAfter.sources; const hidden={agent:null,name:null,state:null,at:null,goodAt:null};
  assert.deepEqual(sources(/** @type {any} */(all.routines)[0]).map((/** @type {any} */ one)=>[one.agent,one.name,one.state]),[['NORA','Ad spend','done'],['OMAR','Payroll check','failed'],[null,null,'gone']]);
  const paused=await changeAgentRoutine(some,{company,agent:ids.ads,action:'edit',routine:routine.id,name:'Daily plan'});
  for(const read of [/** @type {any} */((await readAgentRoutines(some,{company,agent:ids.ads})).routines)[0],/** @type {any} */(await readCompanyRoutines(some,{company})).agents[0].routines[0],/** @type {any} */(paused).routine]) {
   assert.deepEqual(sources(read),[{agent:'NORA',name:'Ad spend',state:'done',at:'2026-12-26T06:00:00.000Z',goodAt:'2026-12-26T06:00:00.000Z'},hidden,{...hidden,state:'gone'}]);
   assert.doesNotMatch(JSON.stringify(read),/Payroll|Omar|ag-|Old report/);
  }
 } finally { await fake.close(); }
});

test('beside it no page is watched, no look is made and no more than one time a day is set, and nothing changes',async()=>{
 const {fake,routine,job}=await engine(); const db=reader('ads'); const held=JSON.stringify(job);
 const change=(/** @type {any} */ asked)=>changeAgentRoutine(db,{company,agent:ids.ads,routine:routine.id,...asked}).then(answer=>answer.state);
 try {
  assert.equal(await change({action:'options',options:{watchUrl:'https://example.com'}}),'startsAfter');
  fake.settings.lookKinds=[{id:'crm.lead',name:'Lead'}]; assert.equal(await change({action:'look',look:{source:'odoo',kind:'crm.lead',filter:null}}),'startsAfter');
  for(const schedule of ['0 * * * *','0 9,17 * * *','*/5 9 * * *']) assert.equal(await change({action:'change',schedule}),'startsAfterDaily');
  assert.equal(JSON.stringify(job),held); assert.equal(await change({action:'change',schedule:'30 11 * * 1-5'}),'done');
 } finally { await fake.close(); }
});
