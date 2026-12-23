import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { createRoutine, readRoutines, setRoutineLook, setRoutineOptions, readRoutineRuns, readRunningRoutines, readRoutineWeek, readLastResult } from '../lib/engine/routines.mjs';
import { readLookFields, readLookKinds } from '../lib/engine/routine-looks.mjs';
import { changeAgentRoutine, readRoutineLooks } from '../lib/agent-routines.mjs';

// #4204: "Only when something is new", as gtmworks asks it of its plugin in the Engine and reads it back. The plugin's own
// side is plugin-routine-looks.test.mjs; what the Engine does with it, docs/engine-probes/routine-look.md.
const company='10000000-0000-0000-0000-000000000001';
const agent='3a000000-0000-0000-0000-000000004204';
const profile=`ag-${agent.replaceAll('-','')}`;
const at=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'});
const kinds=[{id:'crm.lead',name:'Lead'},{id:'sale.order',name:'Sales Order'}];
const fields=[{id:'state',name:'Status',type:'selection',compares:['is','not'],options:[{id:'sale',name:'Sales Order'}]}];
const sales={source:'odoo',kind:'sale.order',filter:null};
const confirmed={source:'odoo',kind:'sale.order',filter:{field:'state',compare:'is',value:'sale'}};
async function engine() {
 const fake=await engineServing(company);
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 Object.assign(fake.settings,{lookKinds:kinds,lookFields:fields});
 const {routine}=await createRoutine(at(fake),{name:'New sales',prompt:'Say what is new',schedule:'0 * * * *'});
 return {fake,routine,job:()=>fake.settings.cron.get(profile).find(each=>each.id===routine.id)};
}
// The signed-in person's session as the database answers it: their Agents, what a change is checked with and what is logged.
function person(role='manager') {
 const logged=[];
 return {logged,rpc:async(name,args)=>{
  if(name==='company_app_agents') return {data:[{agent,name:'Ads',main:false,profile,own:true,connection:'e0000000-0000-0000-0000-000000004204'}],error:null};
  if(role!=='manager'&&['check_routine_change','log_routine_edit'].includes(name)) return {data:null,error:{message:'routineNotAllowed'}};
  if(name==='log_routine_edit') logged.push([args.act,args.value]);
  return {data:null,error:null};
 }};
}

test('the choice is turned on, changed and off again on the Routine\'s own job, and read back with what it saved',async()=>{
 const {fake,routine,job}=await engine();
 try {
  assert.equal(routine.look,null);
  const on=await setRoutineLook(at(fake),{id:routine.id,look:confirmed});
  assert.equal(on.state,'done'); assert.equal(on.routine.options.onEngineDisk,false,'gtmworks\'s own file is not a script of somebody\'s');
  assert.deepEqual(on.routine.look,{state:'found',source:'odoo',kind:'sale.order',name:'Sales Order',filter:confirmed.filter,where:{field:'Status',compare:'is',value:'Sales Order'},lookedAt:null,outcome:null,saved:0,ranAt:null,ranAs:null});
  assert.equal(job().script,`gtmworks-look-${routine.id}.py`);
  // Another option leaves it on, and the Routine's last run is its last run, not its last look.
  await setRoutineOptions(at(fake),{id:routine.id,options:{effort:'low'}});
  Object.assign(fake.settings.looks.get(routine.id),{looked_at:1797998400,outcome:'nothing',saved:14,ran_at:1797912000}); Object.assign(job(),{last_run_at:'2026-12-23T04:00:00+00:00',last_status:'ok'});
  const [read]=(await readRoutines(at(fake))).routines;
  assert.deepEqual([read.look.lookedAt,read.look.saved,read.lastRunAt,read.lastStatus],['2026-12-23T04:00:00.000Z',14,'2026-12-22T04:00:00.000Z',null]);
  fake.settings.looks.get(routine.id).outcome='failed';
  assert.deepEqual((({lastRunAt,lastStatus})=>[lastRunAt,lastStatus])((await readRoutines(at(fake))).routines[0]),['2026-12-23T04:00:00.000Z','ok'],'a look that woke its Agent is a run');
  // The looks unread: that it has the choice, and no last run in place of one not known.
  fake.settings.looks.get(routine.id).saved=undefined; assert.deepEqual((({look,lastRunAt,lastStatus})=>[look,lastRunAt,lastStatus])((await readRoutines(at(fake))).routines[0]),[{state:'unread'},null,null]);
  const off=await setRoutineLook(at(fake),{id:routine.id,look:null});
  assert.deepEqual([off.state,off.routine.look,job().script],['done',null,null]);
  assert.deepEqual(fake.settings.lookAsked.map(({act,body})=>[act,body.look??null]),[['on',{kind:'sale.order',filter:confirmed.filter}],['off',null]]);
 } finally { await fake.close(); }
});

test('neither a script nor a command is taken, by the driver, the route\'s own check or beside a choice, and nothing is sent',async()=>{
 const {fake,routine,job}=await engine(); const db=person();
 try {
  const tried=[undefined,'x.py',true,{...sales,script:'x.py'},{...sales,command:'rm -rf /'},{script:'x.py'},{source:'shell',kind:'sale.order',filter:null},{source:'odoo',kind:'../../etc',filter:null},{source:'odoo',kind:'sale.order'},
   {...sales,filter:{...confirmed.filter,run:'id'}},{...sales,filter:{...confirmed.filter,compare:'=like'}},{...sales,filter:{...confirmed.filter,field:'id) or 1=1'}},{...sales,filter:{...confirmed.filter,value:['a']}},{...sales,filter:'[]'},[sales]];
  for(const look of tried) {
   assert.equal((await setRoutineLook(at(fake),{id:routine.id,look})).state,'failed',JSON.stringify(look));
   assert.equal((await changeAgentRoutine(db,{company,agent,action:'look',routine:routine.id,look})).state,'invalid',JSON.stringify(look));
  }
  for(const options of [{script:'x.py'},{no_agent:true},{monitor_script:'x.py'},{workdir:'/opt/data'},{look:sales}]) assert.equal((await changeAgentRoutine(db,{company,agent,action:'options',routine:routine.id,options})).state,'invalid');
  assert.equal(fake.settings.lookAsked.length,0); assert.equal(job().script??null,null); assert.deepEqual(db.logged,[]);
 } finally { await fake.close(); }
});

test('a change is a Manager\'s, logged as the part it changed, and one that did not land says why and logs nothing',async()=>{
 const {fake,routine,job}=await engine(); const db=person();
 const change=(look,who=db)=>changeAgentRoutine(who,{company,agent,action:'look',routine:routine.id,look});
 try {
  assert.equal((await change(sales,person('contributor'))).state,'notAllowed'); assert.equal(fake.settings.lookAsked.length,0);
  assert.equal((await change(sales)).state,'done'); assert.deepEqual(db.logged,[['routine_options_changed','only_new']]);
  assert.equal((await change(sales)).state,'done'); assert.equal(db.logged.length,1,'what it holds already is no change'); assert.equal(fake.settings.lookAsked.length,1);
  for(const [fault,state] of [[{state:'unread',said:'x'},'unread'],[{status:500,body:{}},'unreachable'],[{status:422,body:{detail:'kind'}},'refused'],[{status:422,body:{detail:'filter value'}},'badValue'],[{state:'watches_page'},'watchesPage'],[{state:'odd'},'failed']]) {
   fake.settings.lookFault=fault; assert.equal((await change(confirmed)).state,state);
  }
  fake.settings.lookFault=null; fake.settings.lookKinds=null; assert.equal((await change(confirmed)).state,'noApp');
  fake.settings.lookKinds=kinds; job().script='mine.py'; assert.equal((await change(confirmed)).state,'ownScript'); assert.equal(job().script,'mine.py');
  assert.equal(db.logged.length,1);
  // A page is not watched beside it: the Engine would look at the page first and stop there.
  job().script=`gtmworks-look-${routine.id}.py`;
  assert.equal((await changeAgentRoutine(db,{company,agent,action:'options',routine:routine.id,options:{watchUrl:'https://example.com'}})).state,'watchesPage'); assert.equal(job().monitor_url??null,null);
 } finally { await fake.close(); }
});

test('what there is to choose from is the App\'s own, or why it is not there',async()=>{
 const {fake}=await engine(); const db=person(); const ask=more=>readRoutineLooks(db,{company,agent,source:'odoo',...more});
 try {
  assert.deepEqual(await readLookKinds(at(fake),{source:'odoo'}),{state:'found',kinds}); assert.deepEqual(await readLookFields(at(fake),{source:'odoo',kind:'sale.order'}),{state:'found',fields});
  assert.deepEqual([(await ask({})).state,(await ask({kind:'sale.order'})).state,(await ask({source:'shell'})).state,(await ask({kind:'../x'})).state],['found','found','invalid','invalid']);
  fake.settings.lookFault={state:'unread'}; assert.equal((await ask({})).state,'unread');
  fake.settings.lookFault=null; fake.settings.lookKinds=null; assert.equal((await ask({})).state,'noApp');
 } finally { await fake.close(); }
});

test('a look that woke nobody is no run anywhere, and a Routine without the choice reads its whole history',async()=>{
 const {fake,routine}=await engine();
 const now=Math.floor(Date.now()/1000);
 const session=(n,more)=>fake.settings.sessions.set(`cron_${routine.id}_${n}`,{profile,started_at:now-1000+n,messages:[{role:'assistant',content:`Result ${n}`,timestamp:now}],...more});
 const asked=()=>fake.settings.managementRequests.map(({path})=>String(path)).filter(path=>path.includes('runs'));
 try {
  session(1); session(2,{asleep:true,active:true,messages:[]});
  assert.equal((await readRoutineRuns(at(fake),{id:routine.id})).runs.length,2); assert.ok(asked().every(path=>path.endsWith('&looks=false')));
  await setRoutineLook(at(fake),{id:routine.id,look:sales}); fake.settings.managementRequests.length=0;
  assert.deepEqual((await readRoutineRuns(at(fake),{id:routine.id})).runs.map(run=>run.result),['Result 1']);
  assert.equal((await readLastResult(at(fake),{id:routine.id})).result.text,'Result 1');
  assert.deepEqual((await readRunningRoutines(at(fake))).running,[]);
  assert.equal((await readRoutineWeek(at(fake),{since:now-86400})).routines[0].runs.length,1);
  assert.ok(asked().length>=2&&asked().every(path=>path.endsWith('&looks=true')));
 } finally { await fake.close(); }
});

// #4344: looks go on after the run that failed, and a look that finds nothing ends well by itself.
test('a look that found nothing never hides that the last run failed, nor that the Routine was stopped before it could look',async()=>{
 const {fake,routine,job}=await engine();
 const row=async()=>(({lastRunAt,lastStatus})=>[lastRunAt,lastStatus])((await readRoutines(at(fake))).routines[0]);
 try {
  await setRoutineLook(at(fake),{id:routine.id,look:sales});
  const look=fake.settings.looks.get(routine.id);
  Object.assign(look,{looked_at:1797998400,outcome:'nothing',saved:3,ran_at:1797912000,ran_as:'failed'}); Object.assign(job(),{last_run_at:'2026-12-23T04:00:00+00:00',last_status:'ok'});
  assert.deepEqual(await row(),['2026-12-22T04:00:00.000Z','failed']);
  look.ran_as='unknown'; assert.deepEqual(await row(),['2026-12-22T04:00:00.000Z','failed'],'cut off by a restart');
  look.ran_as='completed'; assert.deepEqual(await row(),['2026-12-22T04:00:00.000Z','ok']);
  look.ran_as=null; assert.deepEqual(await row(),['2026-12-22T04:00:00.000Z',null],'forgotten by the Engine: not guessed');
  // Hermes stops a Routine whose provider is signed out before its script, so the last look on record is an older one.
  Object.assign(job(),{last_run_at:'2026-12-23T05:00:00+00:00',last_status:'blocked_config'});
  assert.deepEqual(await row(),['2026-12-23T05:00:00.000Z','failed']);
 } finally { await fake.close(); }
});
