import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { createRoutine, readRoutineRuns, readRoutines } from '../lib/engine/routines.mjs';
import { readAfterChoices, setStartsAfter } from '../lib/routine-after.mjs';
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

// #5426: the choice made in the Routine's settings. The database's rule is supabase/tests/routine_after_on_screen.sql; here `may` is its answer.
const [ali,sara]=['20000000-0000-0000-0000-000000005426','20000000-0000-0000-0000-000000005427'];
/** A signed-in person: an Administrator unless `may` is false. Ali sees Ads and not Nora; Sara both. */
const person=(may=true,seen=/** @type {(keyof typeof ids)[]} */(['ads','nora','omar']))=>{
 const calls=/** @type {any[]} */([]); const said=reader(...seen);
 const rows=/** @type {Record<string,any[]>} */({members:[{person_id:ali,role:'contributor',people:{name:'Ali'}},{person_id:sara,role:'manager',people:{name:'Sara'}}],
  member_agent_access:[[ali,ids.ads],[sara,ids.ads],[sara,ids.nora],[sara,ids.omar],[ali,ids.omar]].map(([person_id,agent_id])=>({person_id,agent_id}))});
 return {calls,from:(/** @type {string} */ table)=>{ const query=/** @type {any} */({then:(/** @type {any} */ ok,/** @type {any} */ no)=>Promise.resolve({data:rows[table],error:null}).then(ok,no)});
   for(const step of ['select','eq','neq','is','in','order','range']) query[step]=()=>query; return query; },
  rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ calls.push([name,args]);
   if(name==='is_company_owner') return {data:may,error:null};
   if(name==='check_routine_change') return may?{data:null,error:null}:{data:null,error:{code:'42501',message:'routineNotAllowed'}};
   return said.rpc(name); }};
};
async function open() {
 const fake=await engineServing(company); /** @type {Record<string,string>} */ const jobs={};
 for(const [key,name] of Object.entries({ads:'Daily plan',nora:'Ad spend',omar:'Payroll check'})) {
  const its=profileOf(ids[/** @type {keyof typeof ids} */(key)]); fake.settings.profiles.set(its,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  jobs[key]=/** @type {any} */(await createRoutine({...at(fake),profile:its},{name,prompt:name,schedule:'0 10 * * *'})).routine.id;
 }
 const job=()=>fake.settings.cron.get(profile).find((/** @type {any} */ one)=>one.id===jobs.ads);
 return {fake,jobs,job,nora:{agent:ids.nora,routine:jobs.nora},omar:{agent:ids.omar,routine:jobs.omar},set:(/** @type {any} */ db,/** @type {any} */ sources,/** @type {any} */ agreed=undefined)=>setStartsAfter(db,{company,agent:ids.ads,routine:jobs.ads,sources,agreed})};
}

test('an Administrator reads every Agent\'s Routines to choose from and what is held, one that is gone among them; a Manager reads none',async()=>{
 const {fake,jobs,set,nora,omar,job}=await open();
 try {
  const read=(/** @type {any} */ db)=>readAfterChoices(db,{company,agent:ids.ads,routine:jobs.ads}).then(answer=>/** @type {any} */(answer));
  assert.deepEqual(await read(person()),{agents:[{agent:ids.ads,name:'ADS',routines:[]},{agent:ids.nora,name:'NORA',routines:[{id:jobs.nora,name:'Ad spend'}]},{agent:ids.omar,name:'OMAR',routines:[{id:jobs.omar,name:'Payroll check'}]}],held:[]});
  fake.settings.requests.length=0; assert.equal(await read(person(false)),null); assert.equal(fake.settings.requests.length,0,'the Engine is not asked for a Manager');
  assert.equal((await set(person(),[omar])).state,'done'); assert.equal(job().script,`gtmworks-after-${jobs.ads}.py`);
  fake.settings.starts.get(jobs.ads).sources[0].state='gone';
  assert.deepEqual((await read(person())).held,[{agent:ids.omar,id:jobs.omar,agentName:'OMAR',name:'Payroll check',gone:true}]);
  // Its Agent is no more: it is held under the names kept then, and may be kept beside another.
  const left=person(true,['ads','nora']); fake.settings.cron.delete(profileOf(ids.omar));
  const kept=(await read(left)).held[0]; assert.deepEqual([kept.agent,kept.id,kept.name,kept.gone],[null,jobs.omar,'Payroll check',true]);
  assert.equal((await set(left,[{agent:null,routine:jobs.omar},nora],[{name:'Ali',agents:['NORA']}])).state,'done'); assert.equal(fake.settings.starts.get(jobs.ads).sources.length,2);
  assert.equal((await set(left,[nora])).state,'done'); assert.deepEqual(await set(left,[{agent:null,routine:jobs.omar}]),{state:'ruled',why:'gone'});
 } finally { await fake.close(); }
});

test('a Manager or a Contributor sets and takes off nothing, and the Engine is not told',async()=>{
 const {fake,job,set,nora}=await open(); const before=JSON.stringify(job());
 try {
  for(const sources of [[nora],null]) assert.equal((await set(person(false),sources)).state,'notAllowed');
  assert.equal(JSON.stringify(job()),before); assert.deepEqual(fake.settings.afterAsked,[]);
 } finally { await fake.close(); }
});

test('the Members who would newly read a source are named and nothing is set until they are agreed to, by name; then it is set and logged once',async()=>{
 const {fake,jobs,job,set,nora,omar}=await open(); const before=JSON.stringify(job());
 try {
  const db=person(); const asks={state:'asks',readers:[{name:'Ali',agents:['NORA']}]};
  assert.deepEqual(await set(db,[nora,omar]),asks); assert.deepEqual(await set(db,[nora,omar],[{name:'Sara',agents:['NORA']}]),asks,'agreed about someone else');
  assert.equal(JSON.stringify(job()),before); assert.ok(fake.settings.afterAsked.every((/** @type {any} */ one)=>one.body.check===true)); assert.ok(!db.calls.some(([name])=>name==='log_routine_change'));
  assert.deepEqual(await set(db,[nora,omar],asks.readers),{state:'done',logged:true}); assert.equal(job().script,`gtmworks-after-${jobs.ads}.py`);
  assert.deepEqual(db.calls.filter(([name])=>name==='log_routine_change').map(([,args])=>[args.act,args.routine]),[['routine_after_set','Daily plan']]);
  // Held already: no one newly reads it, and the same choice again is no change.
  db.calls.length=0; assert.deepEqual(await set(db,[omar,nora]),{state:'done',logged:true}); assert.ok(!db.calls.some(([name])=>name==='log_routine_change'));
  assert.equal((await set(db,[nora])).state,'done');
  assert.equal((await set(db,null)).state,'done'); assert.equal(job().script,null); assert.equal(fake.settings.starts.size,0);
  assert.deepEqual(db.calls.filter(([name])=>name==='log_routine_change').map(([,args])=>args.act),['routine_after_set','routine_after_removed']);
 } finally { await fake.close(); }
});

test('a choice the plugin refuses says which rule, before anyone is asked to agree, and nothing is changed or logged',async()=>{
 const {fake,jobs,job,set,nora}=await open(); const db=person();
 try {
  const ruled=async(/** @type {string} */ why,/** @type {any} */ sources=[nora])=>{ const before=JSON.stringify(job()); assert.deepEqual(await set(db,sources),{state:'ruled',why}); assert.equal(JSON.stringify(job()),before,why); };
  await ruled('loop',[{agent:ids.ads,routine:jobs.ads}]); await ruled('gone',[{agent:ids.nora,routine:'999999999999'}]);
  const held=JSON.stringify(job());
  for(const [why,change] of /** @type {[string,object][]} */([['schedule',{schedule:{kind:'cron',expr:'0 * * * *',display:'0 * * * *'}}],['script',{script:'mine.py'}],['page',{monitor_url:'https://example.com'}],['look',{script:`gtmworks-look-${jobs.ads}.py`}]])) {
   Object.assign(job(),{script:null,monitor_url:null},JSON.parse(held),change); await ruled(why);
  }
  Object.assign(job(),{script:null,monitor_url:null},JSON.parse(held));
  await ruled('most',Array.from({length:9},(_,index)=>{ const id=`${index}`.repeat(12); fake.settings.cron.get(profileOf(ids.nora)).push({...job(),id,name:id}); return {agent:ids.nora,routine:id}; }));
  assert.ok(!db.calls.some(([name])=>name==='log_routine_change'));
 } finally { await fake.close(); }
});

test('with none of another Agent\'s chosen, following its own Agent\'s Routines writes the job as before and asks the plugin nothing',async()=>{
 const {fake,jobs,job}=await open(); const db=person();
 try {
  const before=JSON.parse(JSON.stringify(job())); const other=/** @type {any} */(await createRoutine(at(fake),{name:'Numbers',prompt:'Numbers',schedule:'0 9 * * *'})).routine.id;
  assert.equal((await changeAgentRoutine(db,{company,agent:ids.ads,action:'options',routine:jobs.ads,options:{after:[other]}})).state,'done');
  assert.deepEqual(job(),{...before,context_from:[other]}); assert.deepEqual(fake.settings.afterAsked,[]);
 } finally { await fake.close(); }
});
