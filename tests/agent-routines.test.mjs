import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { readRoutines, createRoutine, changeRoutine, pauseRoutine, resumeRoutine, triggerRoutine, deleteRoutine, deliverRoutine, readLastResult, setRoutineOptions, readRoutineReplies, readRoutineRun, readRoutineRuns, readRoutineWeek, readRunningRoutines, editRoutine, cancelRoutineRun } from '../lib/engine/routines.mjs';
import { startRun } from '../lib/engine/runs.mjs';
import { readToolsets } from '../lib/engine/agents.mjs';
import { readCompanyRoutines, readCompanyRoutineWeek, readAgentRoutines, changeAgentRoutine, readRoutineLastResult, readRoutineRuns as readAgentRuns, readRoutineRun as readAgentRun, readRoutineRunFile, readRoutineChoices } from '../lib/agent-routines.mjs';
import { readConfig } from '../lib/engine/config.mjs';
import { cronOf, formOf, inZone, scheduleLabel, whenOf } from '../lib/routine-schedule.mjs';
import { disabledToolsets, profileConfig, noAgentGets, fixedToolsets, managedToolsets } from '../lib/agent-toolsets.mjs';
import { i18n } from '../lib/i18n.mjs';

// An Agent's Routines (#31) are the cron jobs of its own Engine profile (ADR 0016, decision of 2026-11-16): the contract
// lists, makes, changes, pauses, resumes, runs now and deletes them in that one profile, named on every call, and one
// Agent's list never holds another's.
const company='10000000-0000-0000-0000-000000000001';
const [ads,seo]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021'];
const hex=id=>id.replaceAll('-','');
const adsProfile=`ag-${hex(ads)}`; const seoProfile=`ag-${hex(seo)}`;
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const at=(fake,profile)=>({...install(fake),profile});
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
async function twoAgents() {
 const fake=await engineServing(company);
 profileOn(fake,adsProfile); profileOn(fake,seoProfile);
 return fake;
}
const cronCalls=fake=>fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/cron/'));
const profileOfCall=request=>new URL(request.path,'http://m').searchParams.get('profile');

// #5330: a Routine made for a webhook is dated a hundred years on, and only its webhook's events start it.
test('a webhook\'s own Routine says that an event starts it, and names no next run', async () => {
 const fake=await twoAgents();
 try {
  assert.equal((await createRoutine(at(fake,adsProfile),{name:'payments',prompt:'Record it',schedule:'2126-01-01T00:00:00Z'})).state,'done');
  const [read]=(await readRoutines(at(fake,adsProfile))).routines;
  assert.deepEqual([read.schedule.kind,read.nextRunAt,read.on],['event',null,true]);
  assert.equal(scheduleLabel(i18n().t,read.schedule),'When its webhook gets an event');
 } finally { await fake.close(); }
});

test('each Agent\'s Routines are made and listed in its own profile, every request names it, and one list never holds the other\'s', async () => {
 const fake=await twoAgents();
 try {
  const made=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Send me a summary of the ads',schedule:'0 9 * * *',timezone:'Africa/Cairo'});
  assert.equal(made.state,'done');
  assert.equal(made.routine.name,'Ads summary');
  assert.deepEqual(made.routine.schedule,{kind:'cron',expr:'0 9 * * *',minutes:null,display:'0 9 * * *'});
  assert.equal(made.routine.timezone,'Africa/Cairo');
  assert.equal(made.routine.on,true);
  assert.ok(made.routine.nextRunAt);
  assert.equal((await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Check the article rankings',schedule:'0 11 * * 1'})).state,'done');
  const adsList=await readRoutines(at(fake,adsProfile)); const seoList=await readRoutines(at(fake,seoProfile));
  assert.deepEqual(adsList.routines.map(routine=>routine.name),['Ads summary']);
  assert.deepEqual(seoList.routines.map(routine=>routine.name),['Rankings']);
  // The job made went with deliver local: its result stays on the profile, sent nowhere.
  assert.equal(fake.settings.cron.get(adsProfile)[0].deliver,'local');
  for(const request of cronCalls(fake)) assert.ok([adsProfile,seoProfile].includes(profileOfCall(request)),`${request.method} ${request.path} names a profile`);
 } finally { await fake.close(); }
});

// Run now on a run longer than any request (#1356): the pinned Engine answers the trigger only when the run has ended, so
// the run is answered as started once the Engine lists it, and the run goes on; an answer lost after the run started is
// that run's too, and a second press while it runs is busy.
test('run now answers as soon as the Engine lists the new run, while the run goes on to its end', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Weekly report',prompt:'Report',schedule:'0 9 * * 4'});
  // A run of 60 seconds, ended by the test.
  fake.settings.cronRunTakes=60000;
  const pressed=Date.now();
  const ran=await triggerRoutine(at(fake,adsProfile),{id:routine.id},{every:50});
  assert.equal(ran.state,'done');
  assert.ok(Date.now()-pressed<1000,'answered once the run started, long before it ends');
  assert.equal(ran.routine.id,routine.id);
  assert.equal((await readLastResult(at(fake,adsProfile),{id:routine.id})).result.outcome,'running');
  assert.equal((await triggerRoutine(at(fake,adsProfile),{id:routine.id},{every:50})).state,'busy','a second press while it runs');
  assert.equal(fake.settings.cronRunsUsed.length,1,'the second press started no second run');
  fake.settings.finishCronRuns();
  const ended=(await readRoutines(at(fake,adsProfile))).routines[0];
  assert.equal(ended.lastStatus,'ok','the run went on to its end');
  assert.equal((await readLastResult(at(fake,adsProfile),{id:routine.id})).result.outcome,'text');
  // Its answer lost once the run started: the run the Engine lists is this press's.
  fake.settings.cronRunTakes=0; fake.settings.loseCronTriggers=1;
  assert.equal((await triggerRoutine(at(fake,adsProfile),{id:routine.id},{every:50})).state,'done');
  assert.equal(fake.settings.cronRunsUsed.length,2,'two presses, two runs');
 } finally { fake.settings.finishCronRuns(); await fake.close(); }
});

test('run now on an Engine that neither answers nor lists a new run is answered unreachable, and nothing ran', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Weekly report',prompt:'Report',schedule:'0 9 * * 4'});
  fake.settings.silentCronTriggers=1;
  assert.equal((await triggerRoutine(at(fake,adsProfile),{id:routine.id},{watch:400,every:50})).state,'unreachable');
  assert.equal(fake.settings.cronRunsUsed.length,0);
  // A run history that cannot be read is no baseline: the press is not sent.
  fake.settings.cronRunsMalformed=true;
  assert.equal((await triggerRoutine(at(fake,adsProfile),{id:routine.id},{watch:400,every:50})).state,'unreachable');
  fake.settings.cronRunsMalformed=false;
  assert.equal(fake.settings.cronRunsUsed.length,0);
  assert.equal((await readRoutines(at(fake,adsProfile))).routines[0].lastRunAt,null,'the Routine is as it was');
 } finally { await fake.close(); }
});

test('pause, resume, change, run now and delete act on the Agent\'s own Routine only, each with its profile', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Summary',schedule:'0 9 * * *'});
  const other=(await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Rankings',schedule:'0 11 * * 1'})).routine;
  const paused=await pauseRoutine(at(fake,adsProfile),{id:routine.id});
  assert.equal(paused.state,'done'); assert.equal(paused.routine.on,false); assert.equal(paused.routine.nextRunAt,null);
  const resumed=await resumeRoutine(at(fake,adsProfile),{id:routine.id});
  assert.equal(resumed.routine.on,true); assert.ok(resumed.routine.nextRunAt);
  const changed=await changeRoutine(at(fake,adsProfile),{id:routine.id,schedule:'30 8 * * 4',timezone:'Africa/Cairo'});
  assert.equal(changed.routine.schedule.expr,'30 8 * * 4'); assert.equal(changed.routine.timezone,'Africa/Cairo');
  const ran=await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  assert.equal(ran.state,'done'); assert.equal(ran.routine.lastStatus,'ok'); assert.ok(ran.routine.lastRunAt);
  fake.settings.cronOutcome='error';
  assert.equal((await triggerRoutine(at(fake,adsProfile),{id:routine.id})).routine.lastStatus,'failed');
  for(const request of cronCalls(fake).filter(request=>request.path.includes(routine.id))) assert.equal(profileOfCall(request),adsProfile);
  // The Engine acts on whichever profile holds an id, so another Agent's id is refused here and never sent.
  const before=cronCalls(fake).length;
  for(const call of [pauseRoutine,resumeRoutine,triggerRoutine]) assert.equal((await call(at(fake,adsProfile),{id:other.id})).state,'missing');
  assert.equal((await changeRoutine(at(fake,adsProfile),{id:other.id,schedule:'0 1 * * *'})).state,'missing');
  assert.equal((await deleteRoutine(at(fake,adsProfile),{id:other.id})).state,'missing');
  assert.ok(!cronCalls(fake).slice(before).some(request=>request.path.includes(other.id)),'no request named the other Agent\'s Routine');
  assert.equal(fake.settings.cron.get(seoProfile)[0].state,'scheduled','the other Agent\'s Routine is untouched');
  assert.equal((await deleteRoutine(at(fake,adsProfile),{id:routine.id})).state,'deleted');
  assert.deepEqual((await readRoutines(at(fake,adsProfile))).routines,[]);
  assert.equal((await readRoutines(at(fake,seoProfile))).routines.length,1);
 } finally { await fake.close(); }
});

test('a list that holds another profile\'s job, a schedule that is not a plain cron expression and a profile that is not an Agent\'s are refused', async () => {
 const fake=await twoAgents();
 try {
  // An Engine answer that mixed a job of another profile into this one's list: it is never shown as this Agent's.
  fake.settings.cron.set(adsProfile,[{id:'abcdef123456',name:'Stray',prompt:'x',schedule:{kind:'cron',expr:'0 1 * * *'},enabled:true,state:'scheduled'}]);
  const stray={...fake.settings.cron.get(adsProfile)[0]};
  fake.settings.cron.get(adsProfile).push({...stray,id:'abcdef654321',profile:seoProfile});
  const listed=await readRoutines(at(fake,adsProfile));
  assert.deepEqual(listed.routines.map(routine=>routine.id),['abcdef123456']);
  assert.equal((await createRoutine(at(fake,adsProfile),{name:'x',prompt:'x',schedule:'every monday 9am'})).state,'failed');
  assert.equal((await createRoutine(at(fake,adsProfile),{name:'x',prompt:'   ',schedule:'0 9 * * *'})).state,'failed');
  assert.equal((await readRoutines(at(fake,'default'))).state,'failed');
  const unknown=await readRoutines(at(fake,'ag-ffffffffffffffffffffffffffffffff'));
  assert.deepEqual(unknown,{state:'unreachable',routines:null},'an unknown profile is no answer, never an empty list');
  fake.settings.managementStatus=401;
  assert.equal((await readRoutines(at(fake,adsProfile))).state,'refused');
 } finally { await fake.close(); }
});

// The signed-in person's session: company_app_agents lists the Agents they see, and check_routine_change answers their
// Role (`refuse` names the refusal). Every log call is kept.
// `lostAnswers` writes are kept by the database (by their change key, as log_routine_change does) but answer an error.
function session({agents,refuse=null,logFails=false,lostAnswers=0}={}) {
 const logged=[],checked=[],tries=[];
 const db={rpc:async(name,args)=>{
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='check_routine_change') { checked.push(args); return {data:null,error:refuse?{message:refuse}:null}; }
  if(name==='log_routine_edit') { tries.push(args); if(logged.some(row=>row.change===args.change)) return {data:null,error:null}; if(logFails&&tries.length<=logFails) return {data:null,error:{message:'connection reset'}}; logged.push(args); return {data:null,error:null}; }
  if(name==='log_routine_change') { tries.push(args); if(lostAnswers&&tries.length<=lostAnswers) { if(!logged.some(row=>row.change===args.change)) logged.push(args); return {data:null,error:{message:'fetch failed'}}; } if(logged.some(row=>row.change===args.change)) return {data:null,error:null}; if(logFails&&tries.length<=logFails) return {data:null,error:{message:'connection reset'}}; logged.push(args); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
 return {db,logged,checked,tries};
}
// A log row without its change key, which is new for every change.
const plain=({change,...row})=>{ assert.match(change,/^[0-9a-f-]{36}$/); return row; };
// A checked row: the same row without the change key and the Routine's id, which only the log keeps (#3384).
const checkedRow=(row)=>{ const each={...plain(row)}; delete each.routine_id; return each; };
const rows=[
 {agent:ads,name:'Meta Ads',connection:'f0000000-0000-0000-0000-000000000011',profile:adsProfile,main:false,own:true},
 {agent:seo,name:'SEO',connection:'f0000000-0000-0000-0000-000000000021',profile:seoProfile,main:false,own:true},
];

test('Settings reads every Agent the reader sees with its Routines, and each change is checked, made and logged once', async () => {
 const fake=await twoAgents();
 try {
  const {db,logged,checked}=session({agents:rows});
  const made=await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'Send me the cost per lead',schedule:'0 9 * * *',timezone:'Africa/Cairo'});
  assert.equal(made.state,'done');
  const id=made.routine.id;
  assert.deepEqual(logged.map(plain),[{c:company,agent:ads,act:'routine_created',routine:'Send me the cost per lead',schedule:'0 9 * * *',stored:false,routine_id:id}]);
  for(const [action,act,extra] of [['pause','routine_paused',{}],['resume','routine_resumed',{}],['change','routine_changed',{schedule:'15 7 * * 2'}],['run','routine_run',{}]]) {
   assert.equal((await changeAgentRoutine(db,{company,agent:ads,action,routine:id,...extra})).state,'done',action);
   assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act,routine:'Send me the cost per lead',schedule:extra.schedule??null,stored:true,routine_id:id});
  }
  const read=await readCompanyRoutines(db,{company});
  assert.equal(read.state,'found');
  assert.deepEqual(read.agents.map(agent=>[agent.name,agent.state,agent.routines.length]),[['Meta Ads','found',1],['SEO','found',0]]);
  assert.equal(read.agents[0].routines[0].schedule.expr,'15 7 * * 2');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'delete',routine:id})).state,'done');
  assert.equal(logged.at(-1).act,'routine_deleted');
  assert.equal(logged.length,6,'one row for each change');
  // The database checked the very row it then logged, once for each change; the Routine's id is only the row's (#3384).
  assert.deepEqual(checked,logged.map(checkedRow));
  assert.equal(new Set(logged.map(row=>row.change)).size,6,'each change has its own key');
 } finally { await fake.close(); }
});

test('a stored title that now matches secret_like still pauses, resumes, deletes and renames, and each title is told to the database as it is', async () => {
 const fake=await twoAgents();
 try {
  // The Engine holds a Routine whose title matches what public.secret_like refuses today (a password in a sentence).
  const title='Facebook page password is Safwa#Page2027';
  const {routine}=await createRoutine(at(fake,adsProfile),{name:title,prompt:'Post the weekly numbers',schedule:'0 9 * * 4'});
  const {db,logged,checked}=session({agents:rows});
  for(const [action,act] of [['pause','routine_paused'],['resume','routine_resumed']]) {
   assert.equal((await changeAgentRoutine(db,{company,agent:ads,action,routine:routine.id})).state,'done',action);
   assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act,routine:title,schedule:null,stored:true,routine_id:routine.id});
  }
  // Delete acts on the matching stored title too, and writes it withheld.
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'delete',routine:routine.id})).state,'done');
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_deleted',routine:title,schedule:null,stored:true,routine_id:routine.id});
  // A rename acts on the stored title first and checks its new name as one written new.
  const named=await createRoutine(at(fake,adsProfile),{name:title,prompt:'Post the weekly numbers',schedule:'0 9 * * 4'});
  const renamed=await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:named.routine.id,name:'Weekly numbers'});
  assert.equal(renamed.state,'done');
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_text_changed',routine:'Weekly numbers',value:'name',stored:false,routine_id:named.routine.id});
  assert.ok(checked.some(each=>each.act==='routine_text_changed'&&each.routine==='Weekly numbers'&&each.stored!==true),'the new name is checked as new');
  // A create's title is written new.
  await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'Summary',schedule:'0 1 * * *'});
  assert.equal(checked.at(-1).stored,false);
 } finally { await fake.close(); }
});

// #3402: Numbers' week reads what each Agent's Routines did in the last seven days, as the reader: an Agent hidden from
// them is not asked about, and a Routine that did not run this week is no part of it.
test('the week\'s Routine runs are read for the Agents the reader sees alone, each Routine with its runs since the time asked', async () => {
 const fake=await twoAgents();
 try {
  const {routine:ads1}=await createRoutine(at(fake,adsProfile),{name:'Ads daily',prompt:'Read the ads',schedule:'0 9 * * *'});
  await createRoutine(at(fake,adsProfile),{name:'Never ran',prompt:'Nothing',schedule:'0 9 * * 1'});
  const {routine:seo1}=await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Check',schedule:'0 11 * * 1'});
  const now=Math.floor(Date.now()/1000);
  for(const [id,profile,started] of [[ads1.id,adsProfile,now-60],[ads1.id,adsProfile,now-9*86400],[seo1.id,seoProfile,now-60]])
   fake.settings.sessions.set(`cron_${id}_${started*1000}`,{profile,started_at:started,ended_at:started+1,active:false,messages:[]});
  const since=now-7*86400;
  const all=await readCompanyRoutineWeek(session({agents:rows}).db,{company,since});
  assert.deepEqual(all.agents.map(({agent,routines})=>[agent.name,routines.map(routine=>[routine.name,routine.runs.length])]),[['Meta Ads',[['Ads daily',1]]],['SEO',[['Rankings',1]]]]);
  // SEO hidden from the reader: company_app_agents does not list it, and its profile is never asked.
  const before=cronCalls(fake).length;
  const shown=await readCompanyRoutineWeek(session({agents:rows.slice(0,1)}).db,{company,since});
  assert.deepEqual(shown.agents.map(({agent})=>agent.name),['Meta Ads']);
  assert.ok(cronCalls(fake).slice(before).every(request=>profileOfCall(request)!==seoProfile),'the hidden Agent\'s profile is never read');
  assert.equal(all.partial,false,'every history read');
  assert.equal((await readCompanyRoutineWeek(session({agents:rows}).db,{company:'nope',since})).state,'invalid');
  // A history the Engine could not answer makes the week partial, never an Agent that did nothing (#3449 review).
  fake.settings.cronRunsMalformed=true;
  const unread=await readCompanyRoutineWeek(session({agents:rows}).db,{company,since});
  assert.deepEqual([unread.state,unread.agents,unread.partial],['found',[],true]);
  // So does an Agent's profile the Engine does not hold (its Routines list a 404): the week says it may show less (#3473).
  fake.settings.cronRunsMalformed=false;
  fake.settings.profiles.delete(seoProfile);
  const lacking=await readCompanyRoutineWeek(session({agents:rows}).db,{company,since});
  assert.deepEqual([lacking.agents.map(({agent})=>agent.name),lacking.partial],[['Meta Ads'],true]);
 } finally { await fake.close(); }
});

test('a Contributor or a Viewer changes nothing: the database refuses before the Engine is asked, and nothing is logged', async () => {
 const fake=await twoAgents();
 try {
  const owner=session({agents:rows});
  const {routine}=await changeAgentRoutine(owner.db,{company,agent:ads,action:'create',prompt:'Summary',schedule:'0 9 * * *'});
  const before=cronCalls(fake).filter(request=>request.method!=='GET').length;
  const {db,logged}=session({agents:rows,refuse:'routineNotAllowed'});
  for(const action of ['pause','resume','run','delete']) assert.equal((await changeAgentRoutine(db,{company,agent:ads,action,routine:routine.id})).state,'notAllowed');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'change',routine:routine.id,schedule:'0 1 * * *'})).state,'notAllowed');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'More',schedule:'0 1 * * *'})).state,'notAllowed');
  assert.equal(cronCalls(fake).filter(request=>request.method!=='GET').length,before,'the Engine was not changed');
  assert.deepEqual(logged,[]);
  // An Agent hidden from the reader is not found, and nothing is asked of the Engine about it.
  const hidden=session({agents:[rows[1]]});
  assert.equal((await changeAgentRoutine(hidden.db,{company,agent:ads,action:'pause',routine:routine.id})).state,'missing');
  assert.equal((await changeAgentRoutine(hidden.db,{company,agent:ads,action:'pause',routine:'not-an-id'})).state,'invalid');
  assert.equal((await changeAgentRoutine(hidden.db,{company,agent:ads,action:'reboot',routine:routine.id})).state,'invalid');
  assert.equal((await withNoEngine(company,()=>readCompanyRoutines(session({agents:rows}).db,{company}))).state,'noEngine');
 } finally { await fake.close(); }
});

// The install's managed configuration is applied after a profile's own (#1543, ADR 0040): a profile cannot add a
// toolset the managed list lacks or disable one it offers, and the toolsets its Run API offers are the ones its config
// reads.
test('a profile\'s own tool lists never win over the managed configuration, and the toolsets it is offered agree with its config', async () => {
 const fake=await engineServing(company);
 try {
  const conflict={...profileConfig(adsProfile),platform_toolsets:{api_server:['web','browser','tts']},agent:{disabled_toolsets:['cronjob','kanban']}};
  profileOn(fake,adsProfile,conflict);
  const offered=await readToolsets(at(fake,adsProfile));
  assert.equal(offered.state,'found');
  // The managed list, and gtmworks's plugin's own toolset, which the plugin every install loads offers each Agent (#2939).
  assert.deepEqual([...offered.toolsets].sort(),[...fixedToolsets(),'gtmworks'].sort(),'the managed list is the profile\'s list');
  assert.ok(offered.toolsets.includes('web'));
  assert.ok(!offered.toolsets.includes('browser')&&!offered.toolsets.includes('tts'),'a toolset the managed list lacks is not offered');
  assert.ok(offered.toolsets.includes('cronjob')&&offered.toolsets.includes('kanban'),'a toolset the profile disables is offered');
  const read=await readConfig({...at(fake,adsProfile),managementAddress:fake.managementAddress});
  assert.equal(read.state,'found');
  const [listed,disabled]=[read.config.platform_toolsets.api_server,read.config.agent.disabled_toolsets];
  assert.deepEqual(listed,[...managedToolsets],'the config read holds the managed list');
  assert.deepEqual(disabled,[...disabledToolsets],'the config read holds the managed disabled list');
  const answer=await (await fetch(`${fake.address}/p/${adsProfile}/v1/toolsets`,{headers:{Authorization:'Bearer test-only-key'}})).json();
  for(const toolset of answer.data.filter(each=>listed.includes(each.name)||disabled.includes(each.name)))
   assert.equal(toolset.enabled,listed.includes(toolset.name)&&!disabled.includes(toolset.name),`${toolset.name} agrees with the config read`);
 } finally { await fake.close(); }
});

// A Routine asked for in chat (#31): the Agent makes it with the Engine's cronjob tool inside its Run, in its own profile.
// Every Agent is offered that toolset (ADR 0018, spec #389), and the managed configuration is applied after the profile's
// own (ADR 0040, #1543): a profile that disables `cronjob` still gets it, and only the install's managed list can leave it
// out, in which case the same Run makes nothing.
test('a Routine asked for in chat is made in the Agent\'s own profile with the scheduling tool every Agent is offered, and the section lists it', async () => {
 const fake=await engineServing(company);
 try {
  const disablingCronjob=profile=>({...profileConfig(profile),agent:{disabled_toolsets:['cronjob']}});
  profileOn(fake,adsProfile,disablingCronjob(adsProfile)); profileOn(fake,seoProfile,disablingCronjob(seoProfile));
  fake.settings.routineAsks=input=>input.includes('every day at 9')?{name:'Lead summary',prompt:'Send me the lead summary',schedule:'0 9 * * *'}:null;
  const offered=await readToolsets({...at(fake,adsProfile)});
  assert.ok(offered.toolsets.includes('cronjob'),'the managed list offers the scheduling tool, over the profile\'s disable');
  assert.deepEqual(offered.toolsets.filter(name=>noAgentGets.includes(name)),[]);
  assert.ok(await startRun({address:fake.address,profile:adsProfile,key:fake.settings.key,input:'Send me the lead summary every day at 9',sessionKey:'c1',idempotencyKey:'k1'}));
  const listed=await readCompanyRoutines(session({agents:rows}).db,{company});
  assert.deepEqual(listed.agents.map(agent=>[agent.name,agent.routines.map(routine=>routine.name)]),[['Meta Ads',['Lead summary']],['SEO',[]]]);
  // An install whose managed list leaves out the scheduling tool: the same profile's Run makes nothing.
  fake.settings.managedConfig={...fake.settings.managedConfig,platform_toolsets:{...fake.settings.managedConfig.platform_toolsets,
   api_server:fake.settings.managedConfig.platform_toolsets.api_server.filter(name=>name!=='cronjob')}};
  assert.ok(!(await readToolsets({...at(fake,seoProfile)})).toolsets.includes('cronjob'),'the managed list no longer offers it');
  await startRun({address:fake.address,profile:seoProfile,key:fake.settings.key,input:'Send me the lead summary every day at 9',sessionKey:'c2',idempotencyKey:'k2'});
  assert.equal(fake.settings.cron.get(seoProfile)?.length??0,0);
 } finally { await fake.close(); }
});

test('the three schedules Settings writes are read back, in the person\'s words and their zone', () => {
 const en=i18n('en').t;
 assert.equal(cronOf({kind:'daily',h:9,m:0}),'0 9 * * *');
 assert.equal(cronOf({kind:'weekly',dow:4,h:16,m:30}),'30 16 * * 4');
 assert.equal(cronOf({kind:'hourly'}),'0 * * * *');
 assert.equal(cronOf({kind:'daily',h:24,m:0}),null);
 assert.deepEqual(formOf('30 16 * * 4'),{kind:'weekly',dow:4,h:16,m:30});
 assert.deepEqual(formOf('0 9 * * 7'),{kind:'weekly',dow:0,h:9,m:0});
 assert.equal(formOf('*/15 * * * *'),null);
 assert.equal(scheduleLabel(en,{expr:'0 9 * * *',display:null}),'Every day · 9:00 AM');
 assert.equal(scheduleLabel(en,{expr:'0 16 * * 4',display:null}),'Every Thursday · 4:00 PM');
 assert.equal(scheduleLabel(en,{expr:'0 * * * *',display:null}),'Every hour');
 assert.equal(scheduleLabel(en,{expr:null,display:'every 30m'}),'every 30m','a schedule made in chat keeps the Engine\'s words');
 const now=new Date('2026-11-21T10:00:00Z');
 assert.equal(whenOf(en,'en-US','2026-11-22T07:00:00Z','Africa/Cairo',now),'Tomorrow 9:00 AM');
 assert.equal(whenOf(en,'en-US','2026-11-21T14:00:00Z','Africa/Cairo',now),'Today 4:00 PM');
 assert.equal(whenOf(en,'en-US','2026-11-24T07:00:00Z','Africa/Cairo',now),'Tuesday 9:00 AM');
 assert.equal(whenOf(en,'en-US','2025-12-31T07:00:00Z','Africa/Cairo',now),'Wed, Dec 31, 2025 9:00 AM','a run of last year is not read as one of this year');
});

test('a Routine\'s time names its zone to a reader whose clock reads that moment otherwise, and to no other', () => {
 const en=i18n('en').t; const now=new Date('2026-11-21T10:00:00Z'); const at='2026-11-22T07:00:00Z';
 const read=(zone,reader)=>whenOf(en,'en-US',at,zone,now,reader);
 assert.equal(read('Africa/Cairo','UTC'),'Tomorrow 9:00 AM (Cairo time)');
 assert.equal(read('Africa/Cairo','Africa/Cairo'),'Tomorrow 9:00 AM');
 assert.equal(read('Africa/Cairo','Africa/Tripoli'),'Tomorrow 9:00 AM','another zone with the same clock says nothing');
 assert.equal(read('Africa/Cairo',null),'Tomorrow 9:00 AM','the server and the first paint know no reader');
 assert.equal(read(null,'Africa/Cairo'),'Tomorrow 7:00 AM (UTC)');
 assert.equal(read('America/Argentina/Buenos_Aires','UTC'),'Tomorrow 4:00 AM (Buenos Aires time)');
 assert.equal(read('Etc/GMT-3','UTC'),'Tomorrow 10:00 AM (GMT+3)');
 // The clocks are compared at the time itself: Cairo and Riyadh agree in July and not in November.
 assert.equal(inZone(en,'9:00 AM','Africa/Cairo','Asia/Riyadh','2026-07-01T06:00:00Z'),'9:00 AM');
 assert.equal(inZone(en,'9:00 AM','Africa/Cairo','Asia/Riyadh',at),'9:00 AM (Cairo time)');
});

test('an Agent still on the Company\'s shared profile reaches no Routine: the main Agent\'s jobs are never read or changed as its own', async () => {
 const fake=await twoAgents();
 const shared='co-10000000000000000000000000000001';
 try {
  profileOn(fake,shared);
  const {routine}=await createRoutine(at(fake,shared),{name:'Morning brief',prompt:'Brief',schedule:'0 8 * * *'});
  const waiting={agent:seo,name:'SEO',connection:'f0000000-0000-0000-0000-000000000021',profile:shared,main:false,own:false};
  const {db,logged}=session({agents:[waiting]});
  const read=await readCompanyRoutines(db,{company});
  assert.deepEqual(read.agents.map(agent=>[agent.name,agent.state,agent.routines]),[['SEO','failed',null]]);
  assert.equal((await changeAgentRoutine(db,{company,agent:seo,action:'pause',routine:routine.id})).state,'missing');
  assert.equal(fake.settings.cron.get(shared)[0].state,'scheduled','the main Agent\'s Routine is untouched');
  assert.deepEqual(logged,[]);
 } finally { await fake.close(); }
});

test('the database checks the whole log row before the Engine changes, and a log write that fails afterwards still answers done', async () => {
 const fake=await twoAgents();
 try {
  const refused=session({agents:rows,refuse:'routineInvalid'});
  assert.equal((await changeAgentRoutine(refused.db,{company,agent:ads,action:'create',prompt:'Summary',schedule:'0 9 * * *'})).state,'invalid');
  assert.deepEqual(refused.checked,[{c:company,agent:ads,act:'routine_created',routine:'Summary',schedule:'0 9 * * *',stored:false}]);
  assert.equal(fake.settings.cron.get(adsProfile)?.length??0,0,'nothing was made');
  // One failed write is tried again and goes through: done, logged once.
  const blip=session({agents:rows,logFails:1});
  const again=await changeAgentRoutine(blip.db,{company,agent:ads,action:'create',prompt:'Again',schedule:'0 10 * * *'});
  assert.deepEqual([again.state,again.logged,blip.tries.length,blip.logged.length],['done',true,2,1]);
  // A write the database kept but whose answer was lost is tried again with the same key: still one row.
  const lost=session({agents:rows,lostAnswers:1});
  const kept=await changeAgentRoutine(lost.db,{company,agent:ads,action:'create',prompt:'Kept',schedule:'0 11 * * *'});
  assert.deepEqual([kept.state,kept.logged,lost.tries.length,lost.logged.length],['done',true,2,1]);
  assert.equal(lost.tries[0].change,lost.tries[1].change,'the retry carries the same key');
  const outage=session({agents:rows,logFails:9});
  const errors=[]; const said=console.error; console.error=(...args)=>errors.push(args.join(' '));
  try {
   const made=await changeAgentRoutine(outage.db,{company,agent:ads,action:'create',prompt:'Summary',schedule:'0 9 * * *'});
   assert.equal(made.state,'done','the Engine holds it, so a retry would make a second one');
   assert.equal(made.logged,false);
   assert.equal(outage.tries.length,3,'tried three times');
  } finally { console.error=said; }
  assert.equal(fake.settings.cron.get(adsProfile).length,3);
  assert.ok(errors.some(line=>line.includes('Routine change not logged')),'never silent');
 } finally { await fake.close(); }
});

test('a create whose answer is lost is found in the profile\'s list and answered done, so it is never made twice', async () => {
 const fake=await twoAgents();
 try {
  await createRoutine(at(fake,adsProfile),{name:'Earlier',prompt:'Earlier',schedule:'0 7 * * *'});
  fake.settings.loseCronCreates=1;
  const made=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Summarise the ads',schedule:'0 9 * * *'});
  assert.equal(made.state,'done');
  assert.equal(made.routine.name,'Ads summary');
  assert.deepEqual(fake.settings.cron.get(adsProfile).map(job=>job.name),['Earlier','Ads summary'],'one job, not two');
  // An Engine that made nothing answers unreachable, and nothing is claimed as made.
  fake.settings.managementStatus=503;
  assert.equal((await createRoutine(at(fake,adsProfile),{name:'Other',prompt:'Other',schedule:'0 8 * * *'})).state,'unreachable');
  fake.settings.managementStatus=200;
  assert.equal(fake.settings.cron.get(adsProfile).length,2);
 } finally { await fake.close(); }
});

// An Agent's details (#205) read that one Agent's Routines alone, in its own profile, as the reader sees it.
test('an Agent\'s details read its own Routines alone, and an Agent hidden from the reader or not on its own profile is missing', async () => {
 const fake=await twoAgents();
 try {
  await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Summary',schedule:'0 9 * * *'});
  await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Rankings',schedule:'0 11 * * 1'});
  const {db}=session({agents:rows});
  const read=await readAgentRoutines(db,{company,agent:seo});
  assert.equal(read.state,'found');
  assert.deepEqual(read.routines.map(routine=>routine.name),['Rankings']);
  assert.ok(cronCalls(fake).filter(request=>request.method==='GET').every(request=>profileOfCall(request)!==null));
  assert.equal((await readAgentRoutines(session({agents:[rows[0]]}).db,{company,agent:seo})).state,'missing','an Agent hidden from the reader');
  assert.equal((await readAgentRoutines(session({agents:[{...rows[1],own:false}]}).db,{company,agent:seo})).state,'missing','an Agent still on the shared profile');
  assert.equal((await readAgentRoutines(db,{company,agent:'not-an-id'})).state,'invalid');
  assert.equal((await withNoEngine(company,()=>readAgentRoutines(db,{company,agent:seo}))).state,'noEngine');
 } finally { await fake.close(); }
});

// #1029: "send the result to the team chat" is the job's own delivery setting in the Engine, read back from the job.
test('the team chat switch writes the job\'s own delivery setting and reads it back, keeping any other target the job has', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Send me a summary',schedule:'0 9 * * *'});
  assert.equal(routine.toTeamChat,false,'off unless a person turns it on');
  const job=()=>fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  assert.equal(job().deliver,'local');
  const on=await deliverRoutine(at(fake,adsProfile),{id:routine.id,toTeamChat:true});
  assert.equal(on.state,'done');
  assert.equal(on.routine.toTeamChat,true);
  assert.equal(job().deliver,'bot-chat');
  assert.equal((await readRoutines(at(fake,adsProfile))).routines[0].toTeamChat,true,'read back from the job');
  assert.equal((await deliverRoutine(at(fake,adsProfile),{id:routine.id,toTeamChat:false})).routine.toTeamChat,false);
  assert.equal(job().deliver,'local');
  // A target someone set in the Engine itself stays either way; another profile's Bot Chat is not this team chat.
  job().deliver='telegram,bot-chat:other';
  assert.equal((await readRoutines(at(fake,adsProfile))).routines[0].toTeamChat,false);
  await deliverRoutine(at(fake,adsProfile),{id:routine.id,toTeamChat:true});
  assert.equal(job().deliver,'telegram,bot-chat:other,bot-chat');
  await deliverRoutine(at(fake,adsProfile),{id:routine.id,toTeamChat:false});
  assert.equal(job().deliver,'telegram,bot-chat:other');
  // One Agent's job is never switched through another's profile.
  assert.equal((await deliverRoutine(at(fake,seoProfile),{id:routine.id,toTeamChat:true})).state,'missing');
  assert.equal(job().deliver,'telegram,bot-chat:other');
 } finally { await fake.close(); }
});

test('a Routine whose Agent asked a sub-agent for help shows what the Agent answered, not what the sub-agent did', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Send me a summary',schedule:'0 9 * * *'});
  fake.settings.cronReply='The whole report.';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  const {session}=(await readLastResult(at(fake,adsProfile),{id:routine.id})).result;
  // The Engine keeps the sub-agent's session as a child of the run's, with no mark of what it is but its source, and its own
  // read of the run goes on into it (gtmworks-plugin/session_reads.py).
  fake.settings.sessions.set('help',{profile:adsProfile,parent_session_id:session,source:'subagent',started_at:Date.now()/1000,messages:[{role:'user',content:'Read the leads'},{role:'assistant',content:'Only the leads.'}]});
  assert.equal((await readLastResult(at(fake,adsProfile),{id:routine.id})).result.text,'The whole report.');
  assert.equal((await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).runs[0].result,'The whole report.');
  assert.equal((await readRoutineReplies(at(fake,adsProfile),{id:routine.id})).runs[0].reply,'The whole report.');
 } finally { await fake.close(); }
});

test('a Routine\'s last result is read from its newest run: none yet, its text, silent, empty, or failed', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Send me a summary',schedule:'0 9 * * *'});
  const last=()=>readLastResult(at(fake,adsProfile),{id:routine.id});
  assert.deepEqual(await last(),{state:'found',result:null});
  fake.settings.cronReply='Spend 806 EGP, 22 leads.';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  const read=await last();
  assert.equal(read.state,'found'); assert.equal(read.result.outcome,'text'); assert.equal(read.result.text,'Spend 806 EGP, 22 leads.'); assert.ok(read.result.at);
  // The run's own session, which opens it step by step (#1825).
  const session=read.result.session;
  assert.match(String(session),new RegExp(`^cron_${routine.id}_\\d+$`));
  assert.equal((await readRoutineRun(at(fake,adsProfile),{session,routine:routine.id})).run.running,false);
  await new Promise(resolve=>setTimeout(resolve,5));
  fake.settings.cronReply='[SILENT]';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  assert.deepEqual((await last()).result.outcome,'silent');
  assert.ok((await last()).result.session,'a silent run opens too');
  await new Promise(resolve=>setTimeout(resolve,5));
  fake.settings.cronReply='   ';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  assert.deepEqual([(await last()).result.outcome,(await last()).result.text],['empty',null]);
  await new Promise(resolve=>setTimeout(resolve,5));
  fake.settings.cronOutcome='error';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  assert.equal((await last()).result.outcome,'failed');
  assert.equal((await readLastResult(at(fake,seoProfile),{id:routine.id})).state,'missing','never through another Agent\'s profile');
 } finally { await fake.close(); }
});

// #3996: a Routine's earlier runs come from the Engine's run history, newest first, each with when it started, how long
// it took, how it ended and what it answered. The job's last status names the failure of its newest run; an earlier
// row says its own FAILED, CANCELLED or MISSED in its title; a normal finished run is finished, never guessed failed.
test('a Routine\'s earlier runs list their time, duration, outcome and result, and a failed last run is known from the job', async () => {
 const fake=await twoAgents();
 try {
  const {db}=session({agents:rows});
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Weekly report',prompt:'Report',schedule:'0 9 * * 4'});
  const job=fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  const now=Math.floor(Date.now()/1000);
  const put=(suffix,fields)=>{ const id=`cron_${routine.id}_${suffix}`; fake.settings.sessions.set(id,{profile:adsProfile,source:'cron',messages:[],...fields}); return id; };
  const newest=put('5',{started_at:now-100,ended_at:now-60,messages:[{role:'user',content:'Report',timestamp:now-100},{role:'assistant',content:'The newest answer.',timestamp:now-61}],runTitle:'Weekly report'});
  const olderFail=put('4',{started_at:now-300,ended_at:now-295,runTitle:'FAILED · The model did not answer.'});
  const cancelled=put('3',{started_at:now-500,ended_at:now-498,runTitle:'CANCELLED · job removed while running'});
  const missed=put('2',{started_at:now-700,ended_at:now-700,runTitle:'MISSED · missed ×3'});
  const active=put('1',{started_at:now-900,active:true,runTitle:'Weekly report'});
  // The Engine stamps the job as a run ends, after its result was delivered (cron/jobs.py _record_run_outcome).
  Object.assign(job,{last_run_at:new Date((now-55)*1000).toISOString(),last_status:'error'});
  const read=await readRoutineRuns(at(fake,adsProfile),{id:routine.id});
  assert.equal(read.state,'found');
  assert.deepEqual(read.runs.map(run=>({at:run.at,duration:run.duration,outcome:run.outcome,result:run.result,session:run.session})),[
   {at:new Date((now-100)*1000).toISOString(),duration:40,outcome:'failed',result:'The newest answer.',session:newest},
   {at:new Date((now-300)*1000).toISOString(),duration:5,outcome:'failed',result:null,session:olderFail},
   {at:new Date((now-500)*1000).toISOString(),duration:2,outcome:'cancelled',result:null,session:cancelled},
   {at:new Date((now-700)*1000).toISOString(),duration:0,outcome:'missed',result:null,session:missed},
   {at:new Date((now-900)*1000).toISOString(),duration:null,outcome:'running',result:null,session:active},
  ]);
  assert.ok(fake.settings.managementRequests.some(request=>String(request.path).startsWith(`/api/plugins/gtmworks/routine-runs/${routine.id}?`)&&request.path.includes('limit=10&looks=false')));
  // The job now says its last run passed: its newest normal row is finished.
  job.last_status='ok';
  assert.equal((await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).runs[0].outcome,'finished');
  // Another Agent's profile never reads this job's runs, and a malformed history is unreadable, never empty.
  assert.equal((await readRoutineRuns(at(fake,seoProfile),{id:routine.id})).state,'missing');
  fake.settings.cronRunsMalformed=true;
  assert.equal((await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).state,'unreachable');
  fake.settings.cronRunsMalformed=false;
  // The route wrapper reads the same history for a reader who sees the Agent, and nothing for one who does not.
  const shown=await readAgentRuns(db,{company,agent:ads,routine:routine.id});
  assert.equal(shown.state,'found'); assert.equal(shown.runs.length,5);
  const asked=fake.settings.managementRequests.length;
  assert.deepEqual(await readAgentRuns(session({agents:[rows[1]]}).db,{company,agent:ads,routine:routine.id}),{state:'missing',runs:null,next:null});
  assert.equal(fake.settings.managementRequests.length,asked,'nothing is asked of the Engine for an Agent hidden from the reader');
  assert.equal((await readAgentRuns(db,{company,agent:ads,routine:'../x'})).state,'invalid');
  assert.equal((await readAgentRuns(db,{company,agent:'nope',routine:routine.id})).state,'invalid');
 } finally { await fake.close(); }
});

test('a fire the Engine refused because the Routine is already running is no run of it', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Weekly report',prompt:'Report',schedule:'0 9 * * 4'});
  const job=fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  const now=Math.floor(Date.now()/1000);
  const put=(suffix,fields)=>fake.settings.sessions.set(`cron_${routine.id}_${suffix}`,{profile:adsProfile,source:'cron',messages:[],...fields});
  put('1',{started_at:now-100,ended_at:now-60,messages:[{role:'assistant',content:'The answer.',timestamp:now-61}],runTitle:'Weekly report'});
  // A second Run now during that run: the Engine books a failed row, the newest one, and runs nothing.
  put('2',{started_at:now-90,ended_at:now-90,runTitle:'FAILED · Fire claim was not acquired'});
  Object.assign(job,{last_run_at:new Date((now-55)*1000).toISOString(),last_status:'ok'});
  assert.deepEqual((await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).runs.map(run=>run.outcome),['finished']);
  assert.deepEqual((await readRoutineWeek(at(fake,adsProfile),{since:now-7*86400})).routines.map(week=>[week.runs.length,week.failed]),[[1,false]]);
  assert.deepEqual((await readRoutineReplies(at(fake,adsProfile),{id:routine.id})).runs.map(run=>run.reply),['The answer.']);
  assert.equal((await readLastResult(at(fake,adsProfile),{id:routine.id})).result.text,'The answer.');
 } finally { await fake.close(); }
});

// An hourly Routine's run of last month is past the newest ten: the history reads on from the last one listed, to its end.
test('a Routine\'s runs are read past the newest ten to the first there is, and an earlier plugin says it cannot', async () => {
 const fake=await twoAgents();
 try {
  const {db}=session({agents:rows});
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Hourly check',prompt:'Check',schedule:'0 * * * *'});
  const now=Math.floor(Date.now()/1000);
  for(let n=0;n<33;n++) fake.settings.sessions.set(`cron_${routine.id}_${n}`,{profile:adsProfile,source:'cron',messages:[],started_at:now-n*3600,ended_at:now-n*3600+30,endedAs:n===21?'failed':'completed'});
  const pages=[]; let before=null;
  do {
   const read=await readAgentRuns(db,{company,agent:ads,routine:routine.id,before});
   assert.equal(read.state,'found'); pages.push(read.runs); before=read.next;
  } while(before!==null&&pages.length<9);
  assert.deepEqual(pages.map(page=>page.length),[10,20,3]);
  assert.deepEqual(pages.flat().map(run=>run.session),Array.from({length:33},(_,n)=>`cron_${routine.id}_${n}`));
  assert.deepEqual(pages.flat().map(run=>run.outcome).lastIndexOf('failed'),21,'the one run that failed is told as such');
  // A plugin from before this one answers the newest runs whatever is asked: never told as older ones.
  fake.settings.runsEarlier=true;
  const first=await readAgentRuns(db,{company,agent:ads,routine:routine.id});
  assert.deepEqual([first.runs.length,first.next],[10,now-9*3600]);
  assert.equal((await readAgentRuns(db,{company,agent:ads,routine:routine.id,before:first.next})).state,'older');
 } finally { await fake.close(); }
});

// #4365: a job that names no zone, as one an Agent made in a chat, runs by its Agent's own clock, so its times are told in it.
test('a Routine with no time zone of its own is told in the one its Agent runs by', async () => {
 const fake=await twoAgents();
 try {
  await createRoutine(at(fake,adsProfile),{name:'Asked in a chat',prompt:'Report',schedule:'0 9 * * *'});
  await createRoutine(at(fake,adsProfile),{name:'Made in Settings',prompt:'Report',schedule:'0 9 * * *',timezone:'America/New_York'});
  const job=fake.settings.cron.get(adsProfile)[0]; assert.equal(job.timezone,undefined);
  Object.assign(job,{next_run_at:'2026-12-24T09:00:00+02:00'});
  const zones=async()=>(await readRoutines(at(fake,adsProfile))).routines.map(routine=>routine.timezone);
  assert.deepEqual(await zones(),[null,'America/New_York'],'no zone set for the Agent: the Engine\'s own clock');
  fake.settings.profiles.get(adsProfile).config.timezone='Africa/Cairo';
  assert.deepEqual(await zones(),['Africa/Cairo','America/New_York']);
  const routine=(await readRoutines(at(fake,adsProfile))).routines[0]; const t=i18n().t;
  assert.equal(whenOf(t,'en',routine.nextRunAt,routine.timezone,new Date('2026-12-23T12:00:00Z')),'Tomorrow 9:00 AM');
  // Whose clock it is is no reason to call the Routines unread.
  fake.settings.managedFail=(method,path)=>String(path).startsWith('/api/config')?503:null;
  assert.deepEqual(await zones(),[null,'America/New_York']);
 } finally { fake.settings.managedFail=null; await fake.close(); }
});

// #4344: how a run ended is the Engine's own ledger's to say, wherever it is told: its history, the week on Numbers, the row's last
// result and the run's page. The Engine's rows alone leave a run that failed, or one a restart cut off, looking like any
// that finished, and the job's last status is stamped as a run ends, minutes after it started.
test('a run that failed or was cut off is told as failed everywhere, however long it took and however long ago', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Night report',prompt:'Report',schedule:'0 2 * * *'});
  const job=fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  const now=Math.floor(Date.now()/1000);
  const put=(n,start,took,fields)=>{ const id=`cron_${routine.id}_${n}`; fake.settings.sessions.set(id,{profile:adsProfile,started_at:start,ended_at:start+took,messages:[{role:'user',content:'Report',timestamp:start},{role:'assistant',content:`Half of ${n}`,timestamp:start+1}],...fields}); return id; };
  put(1,now-90000,300,{endedAs:'failed'}); put(2,now-80000,300,{endedAs:'unknown'}); put(3,now-70000,300,{endedAs:'completed'});
  const last=put(4,now-60000,600,{endedAs:'failed'});
  Object.assign(job,{last_run_at:new Date((now-59390)*1000).toISOString(),last_status:'error'});
  const outcomes=async()=>(await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).runs.map(run=>run.outcome);
  assert.deepEqual(await outcomes(),['failed','finished','failed','failed']);
  assert.deepEqual((await readRoutineWeek(at(fake,adsProfile),{since:now-7*86400})).routines.map(week=>[week.runs.length,week.failed]),[[4,true]]);
  const page=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:last,routine:routine.id});
  assert.deepEqual([page.run.outcome,page.run.text],['failed','Half of 4'],'what it wrote before it failed is no result');
  const shown=(await readLastResult(at(fake,adsProfile),{id:routine.id})).result; assert.deepEqual([shown.outcome,shown.text],['failed','Half of 4']);
  // An Engine whose ledger forgot them, or an older plugin: the newest is still the job's last status, the others are not guessed.
  for(const [id,found] of fake.settings.sessions) if(id.startsWith(`cron_${routine.id}`)) found.endedAs=null;
  assert.deepEqual(await outcomes(),['failed','finished','finished','finished']);
  // A long tool call: no word for five minutes, and still going, as its scheduler holds it.
  put(5,now-900,0,{active:true,quiet:true,messages:[]});
  assert.equal((await outcomes())[0],'running');
  assert.equal((await readLastResult(at(fake,adsProfile),{id:routine.id})).result.outcome,'running');
  assert.equal((await readRunningRoutines(at(fake,adsProfile))).running.length,1);
  // A result that waits to be delivered is not a run that did not finish.
  job.last_status='delivery_queued'; assert.equal((await readRoutines(at(fake,adsProfile))).routines[0].lastStatus,'ok');
  const read=async()=>(await readRoutines(at(fake,adsProfile))).routines[0];
  job.last_status='blocked_config'; assert.equal((await read()).lastStatus,'failed');
  // A run stopped on request failed at nothing.
  job.last_status='cancelled'; assert.equal((await read()).lastStatus,'cancelled');
  // A run that finished and whose result could not be sent did not fail, in its row or in its history.
  job.last_status='delivery_failed'; assert.equal((await read()).lastStatus,'unsent');
  for(const [id,found] of fake.settings.sessions) if(id.endsWith('_5')) fake.settings.sessions.delete(id);
  assert.equal((await outcomes())[0],'finished');
  // One the Engine paused by itself says which way; a pause a person or the Agent made, with words or none, is no such one.
  Object.assign(job,{enabled:false,state:'paused'});
  for(const [why,stopped] of [['Auto-paused by scheduler: Cron job has nothing to run: the prompt is blank and no script or skill(s) are set.','empty'],
   ['Auto-paused by scheduler: no_agent=True requires a script — with no agent and no script there is nothing for the job to run.','empty'],
   ['auto-disabled: enabled+paused contradiction','engine'],
   // A fire a restart left unproven is held until the Engine can tell how it ended.
   ['Cron execution unverified; reconcile /opt/data/profiles/x/cron/admissions/1.json: Gateway disconnected','engine'],['unknown_execution: cron admission was not replayed','engine'],['Created paused; awaiting operator approval.',undefined],['Waiting for the new list',undefined],[null,undefined]]) {
   job.paused_reason=why; const one=await read();
   assert.equal(one.stopped,stopped,String(why)); assert.ok(!JSON.stringify(one).includes('scheduler'));
  }
 } finally { await fake.close(); }
});

// The pinned release closes a failed run's session with its own line, marked `failed_turn`: what the Engine says, so no
// result, no reply and no words of the Agent's on the run's page.
test('a failed run\'s result is what the Agent wrote, never the Engine\'s line that closes the failed turn', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Night report',prompt:'Report',schedule:'0 2 * * *'});
  const id=`cron_${routine.id}_1`, now=Math.floor(Date.now()/1000);
  const closing={role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:{error:'HTTP 401: Incorrect API key provided',error_surface:{layer:'auth',code:'auth'}},timestamp:now-50};
  const asked={role:'user',content:'Report',timestamp:now-60};
  for(const [wrote,text] of [[[],null],[[{role:'assistant',content:'Half of it',timestamp:now-55}],'Half of it']]) {
   fake.settings.sessions.set(id,{profile:adsProfile,started_at:now-60,ended_at:now-50,endedAs:'failed',messages:[asked,...wrote,closing]});
   const last=(await readLastResult(at(fake,adsProfile),{id:routine.id})).result;
   assert.deepEqual([last.outcome,last.text],['failed',text]);
   assert.equal((await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).runs[0].result,text);
   assert.equal((await readRoutineReplies(at(fake,adsProfile),{id:routine.id})).runs[0].reply,text);
   const page=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:id,routine:routine.id});
   assert.deepEqual([page.run.outcome,page.run.text],['failed',text]);
  }
 } finally { await fake.close(); }
});

// #4386: back from being off, the Engine writes one row for the times it missed, which is no run of the Routine.
test('the times the Engine was off for are told as missed, and never counted or read as a run', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Every minute',prompt:'Report',schedule:'* * * * *'});
  const now=Math.floor(Date.now()/1000);
  const put=(n,start,fields)=>fake.settings.sessions.set(`cron_${routine.id}_${n}`,{profile:adsProfile,started_at:start,ended_at:start,messages:[],...fields});
  const words=text=>[{role:'user',content:'Report',timestamp:now},{role:'assistant',content:text,timestamp:now}];
  put(1,now-900,{endedAs:'failed',messages:words('Half')}); put(2,now-300,{endedAs:'missed',runTitle:'MISSED · missed ×5'});
  const read=()=>Promise.all([readRoutineWeek(at(fake,adsProfile),{since:now-7*86400}),readLastResult(at(fake,adsProfile),{id:routine.id}),readRoutineRuns(at(fake,adsProfile),{id:routine.id})]);
  let [week,last,history]=await read();
  assert.deepEqual(week.routines.map(one=>[one.runs.length,one.failed]),[[1,true]]);
  assert.equal(last.result.text,'Half'); assert.deepEqual(history.runs.map(run=>run.outcome),['missed','failed']);
  put(3,now-299,{endedAs:'completed',messages:words('All there')});
  [week,last,history]=await read();
  assert.deepEqual(week.routines.map(one=>[one.runs.length,one.failed]),[[2,false]]); assert.equal(last.result.text,'All there');
  fake.settings.sessions.delete(`cron_${routine.id}_1`); fake.settings.sessions.delete(`cron_${routine.id}_3`);
  [week,last,history]=await read();
  assert.deepEqual([week.routines,last.result,history.runs.length],[[],null,1],'it has not run, and its history says what it missed');
 } finally { await fake.close(); }
});

test('a run whose conversation the Engine no longer keeps shows the answer its own record holds, or says why it cannot', async () => {
 const fake=await twoAgents();
 try {
  const on=at(fake,adsProfile);
  const {routine}=await createRoutine(on,{name:'Ads summary',prompt:'Send me a summary',schedule:'0 9 * * *'});
  const reply='## Response\n\nSpend 806 EGP, 22 leads 📈.';
  fake.settings.cronReply=reply;
  await triggerRoutine(on,{id:routine.id});
  const held=[...fake.settings.sessions].filter(([session])=>session.startsWith(`cron_${routine.id}_`)).map(([,found])=>found);
  for(const found of held) found.pruned=true;
  const read=async()=>[(await readLastResult(on,{id:routine.id})).result,(await readRoutineRuns(on,{id:routine.id})).runs[0]];
  let [result,run]=await read();
  assert.deepEqual([result.outcome,result.session,result.text],['text',null,reply]);
  assert.deepEqual([run.outcome,run.result,run.session,run.gone],['finished',reply,null,undefined]);
  // No document either: it says so, never that the run wrote nothing, and the record's head is no result.
  for(const found of held) found.undocumented=true;
  [result,run]=await read();
  assert.deepEqual([result.outcome,result.session,result.text],['gone',null,null]);
  assert.deepEqual([run.outcome,run.result,run.session,run.gone],['finished',null,null,true]);
  // One that may leave its Agent asleep has fires with no session that are no loss: its record stands, as before.
  await setRoutineOptions(on,{id:routine.id,options:{watchUrl:'https://example.com/pricing'}});
  assert.equal((await readLastResult(on,{id:routine.id})).result.outcome,'empty');
 } finally { await fake.close(); }
});

// #1825: a run opens from its own session, which must be one of the Agent's own jobs' runs; the page reads its prompt,
// its steps as the Conversation draws them, and the text it ended with, never a copy kept here.
test('a Routine\'s run is found under its own job alone, and reads its prompt, steps and final text', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Weekly report',prompt:'Write the weekly report for the team',schedule:'0 9 * * 4'});
  fake.settings.cronReply='Spend 806 EGP, 22 leads.';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  const last=await readLastResult(at(fake,adsProfile),{id:routine.id});
  const runSession=last.result.session;
  const found=await readRoutineRun(at(fake,adsProfile),{session:runSession,routine:routine.id});
  assert.equal(found.state,'found'); assert.equal(found.routine.id,routine.id); assert.equal(found.run.running,false);
  assert.equal((await readRoutineRun(at(fake,seoProfile),{session:runSession,routine:routine.id})).state,'missing','never through another Agent\'s profile');
  assert.equal((await readRoutineRun(at(fake,adsProfile),{session:'cron_notarun_1',routine:routine.id})).state,'missing','no job of this profile lists it');
  assert.equal((await readRoutineRun(at(fake,adsProfile),{session:'../x',routine:routine.id})).state,'failed');
  const page=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:runSession,routine:routine.id});
  assert.equal(page.state,'found');
  assert.deepEqual([page.run.agent,page.run.agentName,page.run.routine,page.run.routineName],[ads,'Meta Ads',routine.id,'Weekly report']);
  assert.equal(page.run.outcome,'text');
  assert.equal(page.run.prompt,'Write the weekly report for the team');
  assert.equal(page.run.text,'Spend 806 EGP, 22 leads.');
  assert.deepEqual(page.run.steps.list.map(step=>[step.tool,step.state]),[['web_search','done']],'the run\'s one step, as a reply draws it');
  assert.equal(page.run.steps.seconds,2);
  // The Engine stores the words behind its own instruction to the Agent and the run's time: the page shows what was asked.
  const asked=fake.settings.sessions.get(runSession).messages.find(message=>message.role==='user'); const typed=asked.content;
  asked.content=JSON.parse(readFileSync('tests/fixtures/routine-run-asked.json','utf8')).skill;
  assert.equal((await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:runSession,routine:routine.id})).run.prompt,'REPLY The shaped report is ready.');
  asked.content=typed;
  // The reader must see the Agent: one who does not is missing, and so is an Agent still on the shared profile.
  assert.equal((await readAgentRun(session({agents:[rows[1]]}).db,{company,agent:ads,session:runSession,routine:routine.id})).state,'missing');
  assert.equal((await readAgentRun(session({agents:[{...rows[0],own:false}]}).db,{company,agent:ads,session:runSession,routine:routine.id})).state,'missing');
  assert.equal((await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:'../x',routine:routine.id})).state,'invalid');
  assert.equal((await readRoutineRun(at(fake,adsProfile),{session:runSession,routine:'ff00000000ff'})).state,'missing','not a job of this Agent\'s own profile');
  // A history that cannot be read is its own refusal, never "no such run".
  fake.settings.managedFail=(method,path)=>method==='GET'&&String(path).includes(`/routine-runs/${routine.id}`)?503:null;
  assert.equal((await readRoutineRun(at(fake,adsProfile),{session:runSession,routine:routine.id})).state,'unreachable');
  fake.settings.managedFail=null;
  assert.equal((await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:'cron_notarun_1',routine:routine.id})).state,'missing');
  // A run still going is its own state: no final text yet, and the page reads it again.
  fake.settings.cronRunTakes=60000;
  await triggerRoutine(at(fake,adsProfile),{id:routine.id},{every:50});
  const going=await readLastResult(at(fake,adsProfile),{id:routine.id});
  assert.equal(going.result.outcome,'running');
  const running=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:going.result.session,routine:routine.id});
  assert.deepEqual([running.run.outcome,running.run.text,running.run.steps.list.length],['running',null,0]);
  fake.settings.finishCronRuns();
  fake.settings.cronRunTakes=0;
  const ended=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:going.result.session,routine:routine.id});
  assert.deepEqual([ended.run.outcome,ended.run.text],['text','Spend 806 EGP, 22 leads.']);
  // Words the Engine folded its compaction summary behind (#4624) are the run's words alone.
  const kept=fake.settings.sessions.get(going.result.session).messages; const wrote=kept.at(-1); const words=wrote.content;
  wrote.content=`[PRIOR CONTEXT — for reference only; not a new message]\n${words}\n\n[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]\n\n[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted into the summary below.\n\n--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---`;
  const folded=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:going.result.session,routine:routine.id});
  assert.deepEqual([folded.run.outcome,folded.run.text],['text',words]);
  // A run that ended failed and wrote no text is failed, read from the job after its own history.
  fake.settings.cronOutcome='error';
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  const failed=await readAgentRun(session({agents:rows}).db,{company,agent:ads,session:(await readLastResult(at(fake,adsProfile),{id:routine.id})).result.session,routine:routine.id});
  assert.deepEqual([failed.run.outcome,failed.run.text],['failed',null]);
  fake.settings.cronOutcome='ok';
 } finally { fake.settings.cronRunTakes=0; fake.settings.finishCronRuns(); await fake.close(); }
});

// Omar, 2026-12-23: a run's words hand over files as a chat's reply does.
test('a run\'s result names its files apart from its words, and each opens for whoever may open the run, and for nobody else', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Weekly report',prompt:'Report',schedule:'0 9 * * 4'});
  const home=`/work/${adsProfile}`;
  fake.settings.cronReply=`This week.\n\nMEDIA:${home}/report.pdf\n![Leads](${home}/leads.png)\nMEDIA:${home}/attachments/private.png\nMEDIA:/etc/passwd.txt`;
  fake.settings.files.set(`/opt/data/work/${adsProfile}`,[{name:'report.pdf',size:2048,mtime:1}]);
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  const run=(await readLastResult(at(fake,adsProfile),{id:routine.id})).result.session;
  const asked={company,agent:ads,session:run,routine:routine.id};
  const page=await readAgentRun(session({agents:rows}).db,asked);
  assert.deepEqual([page.run.text,page.run.files,page.run.missed],['This week.',[{id:0,key:'0',name:'report.pdf'},{id:1,key:'1',name:'leads.png',image:true}],['private.png','passwd.txt']]);
  assert.ok(!JSON.stringify(page).includes('/work/'),'no path reaches the page');
  const look=async(file,agents=rows,more={})=>{ const read=await readRoutineRunFile(session({agents}).db,{...asked,file,look:true,...more}); return [read.state,read.size]; };
  assert.deepEqual(await look('0'),['found',2048]);
  assert.deepEqual(await look('1'),['missing',undefined],'named, and not in the folder');
  for(const file of ['2','3','9','x','../0']) assert.deepEqual(await look(file),['missing',undefined],file);
  assert.deepEqual(await look('0',[rows[1]]),['missing',undefined],'an Agent the reader is not shown');
  assert.deepEqual(await look('0',rows,{session:'cron_notarun_1'}),['missing',undefined]);
 } finally { await fake.close(); }
});

test('turning the switch on makes the team chat first, is checked and logged as a Routine change, and a Contributor changes nothing', async () => {
 const fake=await twoAgents();
 try {
  const {db,logged,checked}=session({agents:rows});
  const {routine}=await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'Ads summary',schedule:'0 9 * * *'});
  const job=()=>fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  const opened=[];
  const openTeamChat=async()=>{ opened.push(job().deliver); return 'found'; };
  const on=await changeAgentRoutine(db,{company,agent:ads,action:'deliver',routine:routine.id,toTeamChat:true,openTeamChat});
  assert.equal(on.state,'done');
  assert.deepEqual(opened,['local'],'the chat is made before the job is told to deliver into it');
  assert.equal(job().deliver,'bot-chat');
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_team_chat_on',routine:'Ads summary',schedule:null,stored:true,routine_id:routine.id});
  assert.deepEqual(checked.at(-1),checkedRow(logged.at(-1)));
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'deliver',routine:routine.id,toTeamChat:false,openTeamChat})).state,'done');
  assert.equal(opened.length,1,'turning it off makes no chat');
  assert.equal(plain(logged.at(-1)).act,'routine_team_chat_off');
  assert.equal(job().deliver,'local');
  // A chat that cannot be made leaves the job as it was, and logs nothing.
  const before=logged.length;
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'deliver',routine:routine.id,toTeamChat:true,openTeamChat:async()=>'unreachable'})).state,'unreachable');
  assert.equal(job().deliver,'local'); assert.equal(logged.length,before);
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'deliver',routine:routine.id,toTeamChat:'yes',openTeamChat})).state,'invalid');
  // A Contributor: refused by the database before any chat is made or the Engine is asked.
  const contributor=session({agents:rows,refuse:'routineNotAllowed'});
  assert.equal((await changeAgentRoutine(contributor.db,{company,agent:ads,action:'deliver',routine:routine.id,toTeamChat:true,openTeamChat})).state,'notAllowed');
  assert.equal(opened.length,1); assert.equal(job().deliver,'local'); assert.deepEqual(contributor.logged,[]);
  // Any Member shown the Agent reads the last result; one not shown it does not.
  assert.deepEqual(await readRoutineLastResult(db,{company,agent:ads,routine:routine.id}),{state:'found',result:null});
  assert.equal((await readRoutineLastResult(session({agents:[rows[1]]}).db,{company,agent:ads,routine:routine.id})).state,'missing');
  assert.equal((await readRoutineLastResult(db,{company,agent:ads,routine:'../x'})).state,'invalid');
 } finally { await fake.close(); }
});

test('an add asking for the team chat makes the chat first and creates the job delivering into it, logged as the add and the delivery on', async () => {
 const fake=await twoAgents();
 try {
  const {db,logged}=session({agents:rows});
  let chats=0;
  const openTeamChat=async()=>{ chats++; return 'found'; };
  const made=await changeAgentRoutine(db,{company,agent:ads,action:'create',name:'Sunday summary',prompt:'Summarise the week',schedule:'0 9 * * 0',toTeamChat:true,openTeamChat});
  assert.equal(made.state,'done');
  assert.equal(made.routine.toTeamChat,true);
  assert.equal(chats,1,'the chat is made before the job');
  const job=()=>fake.settings.cron.get(adsProfile).find(each=>each.id===made.routine.id);
  assert.equal(job().deliver,'bot-chat','delivered in the create call itself');
  assert.equal((await readRoutines(at(fake,adsProfile))).routines[0].toTeamChat,true,'the new row\'s switch is on');
  assert.deepEqual(logged.map(plain).map(row=>[row.act,row.routine,row.schedule]),[['routine_created','Sunday summary','0 9 * * 0'],['routine_team_chat_on','Sunday summary',null]]);
  // The engine's own create takes the delivery too; with none the job is made as before, with `local`.
  const engineMade=await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Rankings',schedule:'0 11 * * 1',toTeamChat:true});
  assert.equal(engineMade.routine.toTeamChat,true);
  assert.equal(fake.settings.cron.get(seoProfile)[0].deliver,'bot-chat');
  // An answer lost after the job was made is found by its delivery too: a job made with the other destination, looking
  // otherwise identical, is another create's and never this one's answered.
  fake.settings.loseCronCreates=1;
  const lost=await createRoutine(at(fake,seoProfile),{name:'Lost reply',prompt:'Lost reply',schedule:'0 9 * * 2',toTeamChat:true});
  assert.equal(lost.state,'done'); assert.equal(lost.routine.toTeamChat,true);
  fake.settings.cronDropDeliver=true; fake.settings.loseCronCreates=1;
  const ambiguous=await createRoutine(at(fake,seoProfile),{name:'Ambiguous',prompt:'Ambiguous',schedule:'0 9 * * 3',toTeamChat:true});
  assert.equal(ambiguous.state,'unreachable','a job made with the other delivery is not taken as this create');
  assert.equal(fake.settings.cron.get(seoProfile).find(each=>each.name==='Ambiguous').deliver,'local');
  fake.settings.cronDropDeliver=false;
  // Cleared, the job is made as before: local, one log row, no chat made.
  const cleared=await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'Keep it on the task',schedule:'0 8 * * *',toTeamChat:false,openTeamChat});
  assert.equal(cleared.routine.toTeamChat,false);
  assert.equal(fake.settings.cron.get(adsProfile).find(each=>each.id===cleared.routine.id).deliver,'local');
  assert.equal(chats,1);
  assert.equal(plain(logged.at(-1)).act,'routine_created');
  // An Engine that keeps the job without the delivery asked is answered done with the switch off, and only the add is
  // logged: the delivery line is never written for a job that does not hold it.
  fake.settings.cronDropDeliver=true;
  const loggedBefore=logged.length;
  const dropped=await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'Kept on the task',schedule:'0 5 * * *',toTeamChat:true,openTeamChat});
  assert.equal(dropped.state,'done'); assert.equal(dropped.routine.toTeamChat,false);
  assert.equal(logged.length,loggedBefore+1);
  assert.equal(plain(logged.at(-1)).act,'routine_created');
  fake.settings.cronDropDeliver=false;
  // A chat that cannot be made: the Routine is still made, with its result on the task, and only the add is logged.
  const before=logged.length;
  const missed=await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'No chat here',schedule:'0 7 * * *',toTeamChat:true,openTeamChat:async()=>'unreachable'});
  assert.equal(missed.state,'done');
  assert.equal(missed.routine.toTeamChat,false);
  assert.equal(fake.settings.cron.get(adsProfile).find(each=>each.id===missed.routine.id).deliver,'local');
  assert.equal(logged.length,before+1);
  assert.equal(plain(logged.at(-1)).act,'routine_created');
  // A Create naming no boolean for the delivery is refused before anything is asked.
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'create',prompt:'Odd',schedule:'0 6 * * *',toTeamChat:'yes',openTeamChat})).state,'invalid');
  // A Contributor is refused before a chat is made or the Engine is asked.
  const contributor=session({agents:rows,refuse:'routineNotAllowed'});
  const posts=cronCalls(fake).filter(request=>request.method==='POST').length;
  assert.equal((await changeAgentRoutine(contributor.db,{company,agent:ads,action:'create',prompt:'Mine',schedule:'0 6 * * *',toTeamChat:true,openTeamChat})).state,'notAllowed');
  assert.equal(chats,2,'no chat after a refusal');
  assert.equal(cronCalls(fake).filter(request=>request.method==='POST').length,posts);
 } finally { await fake.close(); }
});

// #1258 (docs/engine-probes/routines.md): a Routine's text and name, its own model and its own Skills are fields of the
// Engine's job, each written only when given and read back from the Engine's answer; the Agent's model and Skills are no
// model and no Skill on the job. Another Agent's Routine is never named.
test('a Routine\'s text, name, model and Skills are written to its own job and read back, and one the Engine did not keep is not kept', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Summary',schedule:'0 9 * * *'});
  const other=(await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Rankings',schedule:'0 11 * * 1'})).routine;
  assert.equal(routine.model,null); assert.deepEqual(routine.skills,[]);
  const job=()=>fake.settings.cron.get(adsProfile)[0];
  const text=await editRoutine(at(fake,adsProfile),{id:routine.id,name:'Weekly ads',prompt:'  Send the weekly ads report  '});
  assert.equal(text.state,'done'); assert.equal(text.routine.name,'Weekly ads'); assert.equal(text.routine.prompt,'Send the weekly ads report');
  assert.equal(job().schedule.expr,'0 9 * * *','the schedule is left as it was');
  const model=await editRoutine(at(fake,adsProfile),{id:routine.id,model:{provider:'anthropic',model:'claude-haiku'}});
  assert.deepEqual(model.routine.model,{provider:'anthropic',model:'claude-haiku'});
  assert.deepEqual([job().model,job().provider],['claude-haiku','anthropic']);
  const skills=await editRoutine(at(fake,adsProfile),{id:routine.id,skills:['meta-ads','weekly-report']});
  assert.deepEqual(skills.routine.skills,['meta-ads','weekly-report']);
  assert.equal(skills.routine.model?.model,'claude-haiku','a Skills change leaves the model');
  // A run uses what the job holds.
  await triggerRoutine(at(fake,adsProfile),{id:routine.id});
  assert.deepEqual(fake.settings.cronRunsUsed.at(-1),{id:routine.id,profile:adsProfile,prompt:'Send the weekly ads report',model:'claude-haiku',provider:'anthropic',skills:['meta-ads','weekly-report']});
  // Back to the Agent's own: no model and no Skill on the job.
  const back=await editRoutine(at(fake,adsProfile),{id:routine.id,model:null,skills:[]});
  assert.equal(back.routine.model,null); assert.deepEqual(back.routine.skills,[]);
  assert.deepEqual([job().model,job().provider,job().skills],[null,null,[]]);
  // A provider set alone on the job is its own, read as such, and putting it back on the Agent's model clears it.
  Object.assign(job(),{model:null,provider:'openrouter'});
  assert.deepEqual((await readRoutines(at(fake,adsProfile))).routines[0].model,{provider:'openrouter',model:''});
  assert.equal((await editRoutine(at(fake,adsProfile),{id:routine.id,model:null})).routine.model,null);
  assert.deepEqual([job().model,job().provider],[null,null]);
  // A job written before with only the legacy `skill` reads as that one Skill.
  Object.assign(job(),{skills:undefined,skill:'meta-ads'});
  assert.deepEqual((await readRoutines(at(fake,adsProfile))).routines[0].skills,['meta-ads']);
  // An Engine that answers without the change: not kept, with what it holds.
  fake.settings.cronDrops.add('model'); fake.settings.cronDrops.add('provider');
  const dropped=await editRoutine(at(fake,adsProfile),{id:routine.id,model:{provider:'anthropic',model:'claude-opus'}});
  assert.equal(dropped.state,'notKept'); assert.equal(dropped.routine.model,null);
  fake.settings.cronDrops.clear();
  // A blank text with no Skill is the Engine's refusal; a shape that is not a field is refused before it is asked.
  const before=cronCalls(fake).filter(request=>request.method==='PUT').length;
  for(const change of [{name:7},{model:{provider:'x'}},{skills:['../etc']},{skills:'meta-ads'},{skills:['a','a']},{}])
   assert.equal((await editRoutine(at(fake,adsProfile),{id:routine.id,...change})).state,'failed',JSON.stringify(change));
  assert.equal(cronCalls(fake).filter(request=>request.method==='PUT').length,before,'nothing was sent');
  // A blank text goes to the Engine, which refuses it on a job with no Skill (a Skills-only job may hold none).
  fake.settings.cron.get(adsProfile)[0].skills=[];
  assert.equal((await editRoutine(at(fake,adsProfile),{id:routine.id,prompt:' '})).state,'refused');
  assert.equal(job().prompt,'Send the weekly ads report');
  // Another Agent's Routine is missing here, and never sent.
  assert.equal((await editRoutine(at(fake,adsProfile),{id:other.id,name:'Mine now'})).state,'missing');
  assert.ok(!cronCalls(fake).some(request=>request.method==='PUT'&&request.path.includes(other.id)));
  assert.equal(fake.settings.cron.get(seoProfile)[0].name,'Rankings');
 } finally { await fake.close(); }
});

// #1258: in Settings and in the Agent's details, the people who may change a Routine edit its text and name, give it a
// model of those the Company may use on that Agent or leave it on the Agent's, and give it Skills the Agent has or leave
// it on the Agent's own. Each is checked, written to the Engine's job, read back and logged once with what changed; one
// the Agent cannot use is refused before anything is written.
test('a Routine\'s text, model and Skills are changed as the reader, checked against what the Agent may use, and each change is logged once with what changed', async () => {
 const fake=await twoAgents();
 try {
  fake.settings.profiles.get(adsProfile).credentials={anthropic:{token:'test-only'}};
  fake.settings.profiles.get(adsProfile).provider='anthropic'; fake.settings.profiles.get(adsProfile).model='claude-sonnet';
  fake.settings.subscriptionModels.anthropic=['claude-sonnet','claude-haiku','claude-opus'];
  fake.settings.skills.set(adsProfile,new Map([['meta-ads','---\nname: meta-ads\ndescription: Reads the Meta ads.\n---\n'],['weekly-report','---\nname: weekly-report\ndescription: Writes the week.\n---\n']]));
  // The Company's Providers offer two of the three.
  const access=async()=>({entries:[{id:'sub-anthropic',provider:'anthropic',models:['claude-sonnet','claude-haiku']}]});
  const {db,logged,checked}=session({agents:rows});
  const {routine}=await changeAgentRoutine(db,{company,agent:ads,action:'create',name:'Ads summary',prompt:'Summary',schedule:'0 9 * * *'});
  const job=()=>fake.settings.cron.get(adsProfile)[0];

  const choices=await readRoutineChoices(db,{company,agent:ads,access});
  assert.equal(choices.state,'found');
  assert.deepEqual(choices.agentModel,{provider:'anthropic',model:'claude-sonnet'});
  assert.deepEqual(choices.models.map(choice=>`${choice.provider}/${choice.model}`),['anthropic/claude-sonnet','anthropic/claude-haiku']);
  assert.deepEqual(choices.skills.map(skill=>skill.name).filter(name=>['meta-ads','weekly-report'].includes(name)),['meta-ads','weekly-report']);
  assert.equal((await readRoutineChoices(session({agents:[rows[1]]}).db,{company,agent:ads,access})).state,'missing');
  // A profile with its own model for Routines (`cron.model`): a Routine given none runs on that, so the choice names it.
  fake.settings.profiles.get(adsProfile).config={cron:{model:'claude-haiku',model_provider:'anthropic'}};
  assert.deepEqual((await readRoutineChoices(db,{company,agent:ads,access})).agentModel,{provider:'anthropic',model:'claude-haiku'});
  fake.settings.profiles.get(adsProfile).config={};

  const text=await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Weekly ads',prompt:'Send the weekly ads report',access});
  assert.equal(text.state,'done'); assert.equal(text.routine.name,'Weekly ads');
  assert.deepEqual([job().name,job().prompt],['Weekly ads','Send the weekly ads report']);
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_text_changed',routine:'Weekly ads',value:'name text',stored:false,routine_id:routine.id});
  // A name saved alone leaves the text another person wrote meanwhile, and a text saved alone leaves the name.
  job().prompt='Send the weekly ads report, by campaign';
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Weekly ads report',access})).state,'done');
  assert.deepEqual([job().name,job().prompt],['Weekly ads report','Send the weekly ads report, by campaign']);
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_text_changed',routine:'Weekly ads report',value:'name',stored:false,routine_id:routine.id});
  job().name='Weekly ads';
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,prompt:'Send the weekly ads report',access})).state,'done');
  assert.deepEqual([job().name,job().prompt],['Weekly ads','Send the weekly ads report']);
  assert.equal(plain(logged.at(-1)).value,'text');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,access})).state,'invalid','an edit names a part');
  // #4391: a text written over another than the one its writer opened is not saved, and the answer holds theirs.
  const rowsLogged=logged.length; job().prompt='Another person\'s report';
  const over=await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,prompt:'My report',was:'Send the weekly ads report',access});
  assert.deepEqual([over.state,over.routine.prompt,job().prompt,logged.length],['textChanged','Another person\'s report','Another person\'s report',rowsLogged]);
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Renamed',was:'Send the weekly ads report',access})).state,'done','a name is not a text');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Weekly ads',prompt:'Send the weekly ads report',was:over.routine.prompt,access})).state,'done');
  const model=await changeAgentRoutine(db,{company,agent:ads,action:'model',routine:routine.id,model:'anthropic/claude-haiku',access});
  assert.equal(model.state,'done'); assert.deepEqual(model.routine.model,{provider:'anthropic',model:'claude-haiku'});
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_model_changed',routine:'Weekly ads',value:'anthropic/claude-haiku',stored:true,routine_id:routine.id});
  const skills=await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:['weekly-report'],access});
  assert.equal(skills.state,'done'); assert.deepEqual(job().skills,['weekly-report']);
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_skills_changed',routine:'Weekly ads',value:'weekly-report',stored:true,routine_id:routine.id});
  // Its next run uses the new text, its model and its Skills.
  await changeAgentRoutine(db,{company,agent:ads,action:'run',routine:routine.id});
  assert.deepEqual(fake.settings.cronRunsUsed.at(-1),{id:routine.id,profile:adsProfile,prompt:'Send the weekly ads report',model:'claude-haiku',provider:'anthropic',skills:['weekly-report']});
  // Back on the Agent's own: the run uses the Agent's model and loads no Skill of its own.
  await changeAgentRoutine(db,{company,agent:ads,action:'model',routine:routine.id,model:null,access});
  await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:[],access});
  assert.deepEqual(logged.slice(-2).map(plain).map(row=>[row.act,row.value]),[['routine_model_changed',null],['routine_skills_changed',null]]);
  await changeAgentRoutine(db,{company,agent:ads,action:'run',routine:routine.id});
  assert.deepEqual(fake.settings.cronRunsUsed.at(-1),{id:routine.id,profile:adsProfile,prompt:'Send the weekly ads report',model:'claude-sonnet',provider:'anthropic',skills:[]});

  // A model the Company does not offer this Agent and a Skill it does not have are refused, and nothing is written.
  const count=logged.length; const puts=()=>cronCalls(fake).filter(request=>request.method==='PUT').length; const before=puts();
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'model',routine:routine.id,model:'anthropic/claude-opus',access})).state,'modelNotOffered');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'model',routine:routine.id,model:'openai/gpt-x',access})).state,'modelNotOffered');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:['seo-audit'],access})).state,'skillUnknown');
  for(const change of [{action:'edit',prompt:'x',name:9},{action:'model',model:'claude-haiku'},{action:'skills',skills:'meta-ads'}])
   assert.equal((await changeAgentRoutine(db,{company,agent:ads,routine:routine.id,access,...change})).state,'invalid',JSON.stringify(change));
  // What it holds already writes and logs nothing.
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'model',routine:routine.id,model:null,access})).state,'done');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Weekly ads',prompt:'Send the weekly ads report',access})).state,'done');
  assert.equal(puts(),before); assert.equal(logged.length,count);
  // A Routine with no Skill left with no text is the Engine's refusal, and nothing is logged.
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,prompt:'',access})).state,'refused');
  assert.equal(logged.length,count); assert.equal(job().prompt,'Send the weekly ads report');
  // An answer lost after the Engine changed the job: the job is read again, and the change it holds is done and logged
  // once; asked again, it holds it already and nothing more is written.
  fake.settings.loseCronEdits=1;
  const lost=await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:['meta-ads'],access});
  assert.equal(lost.state,'done'); assert.deepEqual(job().skills,['meta-ads']);
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_skills_changed',routine:'Weekly ads',value:'meta-ads',stored:true,routine_id:routine.id});
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:['meta-ads'],access})).state,'done');
  assert.equal(logged.length,count+1);
  // A Routine its Skills alone drive is renamed with no text; one with no Skill needs some.
  const renamed=await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Weekly ads',prompt:'',access});
  assert.equal(renamed.state,'done'); assert.equal(job().prompt,'');
  await changeAgentRoutine(db,{company,agent:ads,action:'edit',routine:routine.id,name:'Weekly ads',prompt:'Send the weekly ads report',access});
  await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:[],access});
  const base=logged.length;
  // A change the Engine answers without is not kept, and logs nothing.
  fake.settings.cronDrops.add('skills');
  const dropped=await changeAgentRoutine(db,{company,agent:ads,action:'skills',routine:routine.id,skills:['meta-ads'],access});
  assert.equal(dropped.state,'notKept'); assert.deepEqual(dropped.routine.skills,[]); assert.equal(logged.length,base);
  fake.settings.cronDrops.clear();
  // Every row logged was checked by the database first.
  for(const row of logged) assert.ok(checked.some(each=>each.act===row.act&&each.routine===row.routine),row.act);

  // A Contributor or a Viewer is refused by the database before the Engine is read or changed.
  const contributor=session({agents:rows,refuse:'routineNotAllowed'});
  const reads=fake.settings.managementRequests.length;
  for(const change of [{action:'edit',prompt:'Mine',name:'Mine'},{action:'model',model:'anthropic/claude-opus'},{action:'skills',skills:['seo-audit']}])
   assert.equal((await changeAgentRoutine(contributor.db,{company,agent:ads,routine:routine.id,access,...change})).state,'notAllowed',change.action);
  assert.ok(!fake.settings.managementRequests.slice(reads).some(request=>request.method==='PUT'||String(request.path).startsWith('/api/model')||String(request.path).startsWith('/api/skills')),'nothing of what the Agent may use was read, nothing written');
  assert.deepEqual(contributor.logged,[]); assert.equal(job().name,'Weekly ads');
 } finally { await fake.close(); }
});

// A Routine's run holds no Turn, so the Agent page's Stop cancels it with the Engine's own cancel.
test('a Routine\'s run that is going is cancelled in its own profile, its schedule kept, and reads cancelled', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Sum up',schedule:'0 9 * * *'});
  const nextRun=fake.settings.cron.get(adsProfile)[0].next_run_at;
  fake.settings.cronRunTakes=20000;
  const going=triggerRoutine(at(fake,adsProfile),{id:routine.id},{watch:50,every:10});
  await going;
  assert.equal((await readRunningRoutines(at(fake,adsProfile))).running.length,1);
  assert.deepEqual(await cancelRoutineRun(at(fake,adsProfile),{id:routine.id}),{state:'stopped'});
  assert.deepEqual((await readRunningRoutines(at(fake,adsProfile))).running,[]);
  assert.equal((await readRoutineRuns(at(fake,adsProfile),{id:routine.id})).runs[0].outcome,'cancelled');
  assert.equal((await readRoutines(at(fake,adsProfile))).routines[0].on,true);
  assert.equal(fake.settings.cron.get(adsProfile)[0].next_run_at,nextRun);
  assert.deepEqual(await cancelRoutineRun(at(fake,adsProfile),{id:routine.id}),{state:'none'});
  for(const end of [...fake.settings.cronHeld]) end();
 } finally { await fake.close(); }
});

// A Run now pressed while a run goes is refused, and the Engine books it as a newer failed row ("Fire claim was not
// acquired"): the run before it is still going, and the Agent still works.
test('a run still going is found behind a newer row of a refused Run now', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Sum up',schedule:'0 9 * * *'});
  const now=Math.floor(Date.now()/1000);
  fake.settings.sessions.set(`cron_${routine.id}_1`,{profile:adsProfile,started_at:now-60,ended_at:now-60,active:true,messages:[]});
  fake.settings.sessions.set(`cron_${routine.id}_2`,{profile:adsProfile,started_at:now-30,ended_at:now-30,active:false,pruned:true,messages:[]});
  fake.settings.cron.get(adsProfile)[0].last_run_at=new Date(now*1000).toISOString();
  assert.deepEqual((await readRunningRoutines(at(fake,adsProfile))).running,[{id:routine.id,startedAt:new Date((now-60)*1000).toISOString()}]);
 } finally { await fake.close(); }
});
