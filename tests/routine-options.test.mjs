import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { createRoutine, changeRoutine, readRoutines, setRoutineOptions, readDeliveryTargets, readBlueprints, instantiateBlueprint, deliverRoutine } from '../lib/engine/routines.mjs';

// The Routines slice of #3707: how a Routine runs beyond its schedule (one-time runs, repeat N times, how late a missed run
// may start, catching up, effort, toolsets), where its result and its failures go, the page it watches, the Routines it
// follows, and the Engine's blueprints. Each is the Engine's own field of the job (docs/engine-probes/routines.md), written
// to the Agent's own profile and read back.
const company='10000000-0000-0000-0000-000000000001';
const [ads,seo]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021'];
const hex=id=>id.replaceAll('-','');
const adsProfile=`ag-${hex(ads)}`; const seoProfile=`ag-${hex(seo)}`;
const at=(fake,profile)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'});
const profileOn=(fake,name)=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
async function twoAgents() {
 const fake=await engineServing(company);
 profileOn(fake,adsProfile); profileOn(fake,seoProfile);
 return fake;
}
const puts=fake=>fake.settings.managementRequests.filter(request=>request.method==='PUT'&&String(request.path).startsWith('/api/cron/'));

test('a Routine\'s options are written to its own job and read back, and one the Engine did not keep is not kept', async () => {
 const fake=await twoAgents();
 try {
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Ads summary',prompt:'Summary',schedule:'0 9 * * *'});
  const {routine:first}=await createRoutine(at(fake,adsProfile),{name:'Collect',prompt:'Collect the numbers',schedule:'0 8 * * *'});
  const {routine:theirs}=await createRoutine(at(fake,seoProfile),{name:'Rankings',prompt:'Rankings',schedule:'0 11 * * 1'});
  assert.deepEqual(routine.options,{repeat:{times:null,completed:0},graceMinutes:null,catchUp:null,effort:null,toolsets:null,alsoTo:[],failuresTo:null,watchUrl:null,after:[],onEngineDisk:false});
  const job=()=>fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  const set=await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{repeat:5,graceMinutes:30,catchUp:false,effort:'high',toolsets:['web','file'],failuresTo:'bot-chat',
   watchUrl:'https://example.com/pricing',after:[first.id]}});
  assert.equal(set.state,'done');
  assert.deepEqual(set.routine.options,{repeat:{times:5,completed:0},graceMinutes:30,catchUp:false,effort:'high',toolsets:['web','file'],alsoTo:[],failuresTo:'bot-chat',
   watchUrl:'https://example.com/pricing',after:[first.id],onEngineDisk:false});
  assert.deepEqual([job().repeat,job().grace_minutes,job().catch_up,job().reasoning_effort,job().enabled_toolsets,job().failure_deliver,job().monitor_url,job().context_from],
   [{times:5,completed:0},30,false,'high',['web','file'],'bot-chat','https://example.com/pricing',[first.id]]);
  assert.equal(job().schedule.expr,'0 9 * * *','the schedule is left as it was');
  // Back on the Engine's defaults: until stopped, no grace or catch-up of its own, the model's effort, every tool, failures
  // where the result goes, no page watched, no Routine followed. No tool at all is an empty list, kept as one.
  const back=await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{repeat:null,graceMinutes:null,catchUp:null,effort:null,toolsets:[],failuresTo:null,watchUrl:null,after:[]}});
  assert.deepEqual(back.routine.options,{repeat:{times:null,completed:0},graceMinutes:null,catchUp:null,effort:null,toolsets:[],alsoTo:[],failuresTo:null,watchUrl:null,after:[],onEngineDisk:false});
  assert.equal((await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{toolsets:null}})).routine.options.toolsets,null);
  // Another channel beside the team chat: the switch's own target is kept as it was.
  await deliverRoutine(at(fake,adsProfile),{id:routine.id,toTeamChat:true});
  const also=await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{alsoTo:['telegram']}});
  assert.deepEqual([also.routine.options.alsoTo,also.routine.toTeamChat,job().deliver],[['telegram'],true,'telegram,bot-chat']);
  assert.deepEqual((await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{alsoTo:[]}})).routine.toTeamChat,true);
  assert.equal(job().deliver,'bot-chat');
  // The Engine's refusals: a grace on a schedule that is not cron, a Routine of another profile to follow.
  const {routine:interval}=await createRoutine(at(fake,adsProfile),{name:'Often',prompt:'Look',schedule:'every 120m'});
  assert.equal((await setRoutineOptions(at(fake,adsProfile),{id:interval.id,options:{graceMinutes:10}})).state,'refused');
  assert.equal((await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{after:[theirs.id]}})).state,'refused');
  // A shape that is no option, or a value out of its range, is refused before the Engine is asked; so is a Routine
  // following itself, and another Agent's Routine is missing here and never sent.
  const before=puts(fake).length;
  for(const options of [{},{repeat:0},{repeat:1001},{repeat:'5'},{graceMinutes:-1},{graceMinutes:1441},{catchUp:'yes'},{effort:'huge'},{toolsets:['Web Search']},{toolsets:['web','web']},
   {alsoTo:['local']},{alsoTo:['bot-chat']},{alsoTo:'telegram'},{failuresTo:'a b'},{watchUrl:'file:///etc/passwd'},{watchUrl:'not a page'},{after:['../x']},{after:[routine.id]},{folder:'/tmp'},{script:'x.py'}])
   assert.equal((await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options})).state,'failed',JSON.stringify(options));
  assert.equal((await setRoutineOptions(at(fake,adsProfile),{id:theirs.id,options:{repeat:2}})).state,'missing');
  assert.equal(puts(fake).length,before,'nothing was sent');
  // An Engine that answers without the change: not kept, with what it holds.
  fake.settings.cronDrops.add('reasoning_effort');
  const dropped=await setRoutineOptions(at(fake,adsProfile),{id:routine.id,options:{effort:'low'}});
  assert.equal(dropped.state,'notKept'); assert.equal(dropped.routine.options.effort,null);
  fake.settings.cronDrops.clear();
  // A Routine made in the Engine itself that runs a script, or works in a folder, on the Engine's own disk says so; gtmworks
  // never sets either (ADR 0042).
  Object.assign(job(),{script:'collect.py',no_agent:true});
  assert.equal((await readRoutines(at(fake,adsProfile))).routines.find(each=>each.id===routine.id).options.onEngineDisk,true);
 } finally { await fake.close(); }
});

test('a one-time Routine runs once at the moment chosen, a past moment is the Engine\'s refusal, and a repeating one can become one-time', async () => {
 const fake=await twoAgents();
 try {
  const when=new Date(Date.now()+3*864e5); when.setUTCSeconds(0,0);
  const moment=when.toISOString().replace('.000Z','Z');
  const made=await createRoutine(at(fake,adsProfile),{name:'Launch post',prompt:'Post the launch',schedule:moment});
  assert.equal(made.state,'done');
  assert.equal(made.routine.schedule.kind,'once');
  assert.equal(made.routine.nextRunAt,when.toISOString());
  assert.deepEqual(made.routine.options.repeat,{times:1,completed:0},'a one-time run is one run');
  assert.equal((await createRoutine(at(fake,adsProfile),{name:'Late',prompt:'Too late',schedule:'2020-01-01T09:00:00Z'})).state,'refused');
  for(const schedule of ['2026-13-01T09:00:00Z','2026-12-20T09:00:00','2026-12-20 09:00:00Z','tomorrow at 9'])
   assert.equal((await createRoutine(at(fake,adsProfile),{name:'x',prompt:'x',schedule})).state,'failed',schedule);
  const {routine}=await createRoutine(at(fake,adsProfile),{name:'Daily',prompt:'Daily',schedule:'0 9 * * *'});
  const once=await changeRoutine(at(fake,adsProfile),{id:routine.id,schedule:moment});
  assert.equal(once.state,'done'); assert.equal(once.routine.schedule.kind,'once'); assert.equal(once.routine.options.repeat.times,1);
  const again=await changeRoutine(at(fake,adsProfile),{id:routine.id,schedule:'0 10 * * *'});
  assert.equal(again.routine.schedule.kind,'cron'); assert.equal(again.routine.options.repeat.times,null,'a repeating one is until stopped again');
 } finally { await fake.close(); }
});

test('a one-time Routine whose moment passed while the Engine was off runs once it is back, unless a person chose to skip it (#4375)', async () => {
 const fake=await twoAgents();
 try {
  const on=at(fake,adsProfile), when=Date.now()+3600e3, moment=new Date(when).toISOString().replace(/\.\d+Z$/,'Z');
  const {routine:made}=await createRoutine(on,{name:'Tonight',prompt:'Post the launch',schedule:moment});
  const {routine:daily}=await createRoutine(on,{name:'Moved to tonight',prompt:'Check the ads',schedule:'0 9 * * *'});
  await changeRoutine(on,{id:daily.id,schedule:moment});
  const {routine:skips}=await createRoutine(on,{name:'Only on time',prompt:'Say good luck',schedule:'0 9 * * *'});
  await setRoutineOptions(on,{id:skips.id,options:{catchUp:false}});
  assert.equal((await changeRoutine(on,{id:skips.id,schedule:moment})).routine.options.catchUp,false,'their choice stays');
  await fake.stop(); await fake.start(when+6*3600e3);
  // The first call after may find the connection of before, closed.
  let listed=null; for(let asked=0;!listed&&asked<5;asked++) listed=(await readRoutines(on)).routines;
  assert.deepEqual([made.id,daily.id].map(id=>{ const one=listed.find(each=>each.id===id); return one&&[one.state,one.lastStatus]; }),[['completed','ok'],['completed','ok']]);
  assert.equal(listed.some(each=>each.id===skips.id),false,'the Engine takes one it skips away');
  // Back to a repeating one, it is on the Engine's own rule again.
  const {routine:once}=await createRoutine(on,{name:'Later',prompt:'Later',schedule:new Date(Date.now()+864e5).toISOString().replace(/\.\d+Z$/,'Z')});
  assert.equal(once.options.catchUp,true);
  assert.equal((await changeRoutine(on,{id:once.id,schedule:'0 9 * * *'})).routine.options.catchUp,null);
 } finally { await fake.close(); }
});

test('a finished one-time Routine is started again at its new time, and takes no repeating one', async () => {
 const fake=await twoAgents();
 try {
  const on=at(fake,adsProfile), iso=ms=>new Date(ms).toISOString().replace(/\.\d+Z$/,'Z'), when=Date.now()+3600e3;
  const {routine:made}=await createRoutine(on,{name:'Once',prompt:'Post the launch',schedule:iso(when)});
  await fake.stop(); await fake.start(when+6*3600e3);
  let done=null; for(let asked=0;!done&&asked<5;asked++) done=(await readRoutines(on)).routines?.find(each=>each.id===made.id);
  assert.equal(done.state,'completed');
  // As one made outside gtmworks, with no rule of its own for a missed run.
  const job=fake.settings.cron.get(adsProfile).find(each=>each.id===made.id); delete job.catch_up;
  const next=iso(Date.now()+2*864e5);
  const set=await changeRoutine(on,{id:made.id,schedule:next});
  assert.deepEqual([set.state,set.routine?.state,set.routine?.nextRunAt,set.routine?.options.catchUp],['done','scheduled',new Date(next).toISOString(),true]);
  Object.assign(job,{state:'completed',next_run_at:null});
  assert.equal((await changeRoutine(on,{id:made.id,schedule:'2020-01-01T09:00:00Z'})).state,'refused');
  assert.equal((await changeRoutine(on,{id:made.id,schedule:'0 9 * * *'})).state,'refused');
  // An Engine whose plugin is of the release before has no such route: it says so, not that the Routine is gone.
  fake.settings.earlierPlugin={revision:'000000000000',lacks:[`POST /routine-again/${made.id}`]};
  assert.equal((await changeRoutine(on,{id:made.id,schedule:next})).state,'older');
 } finally { await fake.close(); }
});

test('the channels a result may go to are the Engine\'s connected platforms, never the task or a team chat', async () => {
 const fake=await twoAgents();
 try {
  assert.deepEqual(await readDeliveryTargets(at(fake,adsProfile)),{state:'found',targets:[]});
  fake.settings.cronTargets=[{id:'telegram',name:'Telegram',home_target_set:true,home_env_var:'TELEGRAM_HOME_CHANNEL'},{id:'discord',name:'Discord',home_target_set:false,home_env_var:null}];
  assert.deepEqual(await readDeliveryTargets(at(fake,adsProfile)),{state:'found',targets:[{id:'telegram',name:'Telegram',ready:true},{id:'discord',name:'Discord',ready:false}]});
  const asked=fake.settings.managementRequests.filter(request=>String(request.path).startsWith('/api/cron/delivery-targets'));
  assert.ok(asked.every(request=>new URL(request.path,'http://m').searchParams.get('profile')===adsProfile));
  assert.equal((await readDeliveryTargets(at(fake,'default'))).state,'failed');
  fake.settings.managementStatus=401;
  assert.equal((await readDeliveryTargets(at(fake,adsProfile))).state,'refused');
 } finally { await fake.close(); }
});

test('a blueprint makes a Routine on the Agent\'s own profile at the person\'s wall time, and a slot the Engine refuses says why', async () => {
 const fake=await twoAgents();
 try {
  const listed=await readBlueprints(at(fake,adsProfile));
  assert.equal(listed.state,'found');
  const brief=listed.blueprints.find(each=>each.key==='morning-brief');
  assert.ok(brief,'the built-in morning brief is offered');
  assert.deepEqual(brief.fields.map(field=>[field.name,field.type]),[['time','time'],['deliver','enum']]);
  const made=await instantiateBlueprint(at(fake,adsProfile),{blueprint:'morning-brief',values:{time:'07:30',deliver:'local'},timezone:'Africa/Cairo'});
  assert.equal(made.state,'done');
  assert.equal(made.routine.name,'Morning briefing');
  assert.equal(made.routine.schedule.expr,'30 7 * * *');
  assert.equal(made.routine.timezone,'Africa/Cairo');
  assert.deepEqual((await readRoutines(at(fake,adsProfile))).routines.map(each=>each.name),['Morning briefing']);
  assert.deepEqual((await readRoutines(at(fake,seoProfile))).routines,[]);
  // A zone the Engine answers but does not keep leaves the Routine made on the Engine's clock, and says so.
  fake.settings.cronDrops=new Set(['timezone']);
  const unzoned=await instantiateBlueprint(at(fake,adsProfile),{blueprint:'custom-reminder',values:{what:'stretch',time:'16:00',recurrence:'weekdays',deliver:'local'},timezone:'Africa/Cairo'});
  fake.settings.cronDrops=new Set();
  assert.equal(unzoned.state,'done');
  assert.equal(unzoned.zoneUnset,true);
  assert.equal(made.zoneUnset,undefined,'a zone the Engine kept is no warning');
  const refused=await instantiateBlueprint(at(fake,adsProfile),{blueprint:'morning-brief',values:{time:'25:00'}});
  assert.equal(refused.state,'refused'); assert.match(refused.reason,/invalid time/);
  assert.equal((await instantiateBlueprint(at(fake,adsProfile),{blueprint:'no-such-thing',values:{}})).state,'missing');
  for(const use of [{blueprint:'../x',values:{}},{blueprint:'morning-brief',values:{time:7}},{blueprint:'morning-brief',values:[]},{blueprint:'morning-brief',values:{}, timezone:'Not a zone!'}])
   assert.equal((await instantiateBlueprint(at(fake,adsProfile),use)).state,'failed',JSON.stringify(use));
 } finally { await fake.close(); }
});

// The signed-in person's session (as tests/agent-routines.test.mjs's): company_app_agents lists the Agents they see,
// check_routine_change answers their Role (`refuse`), and every log call is kept.
function session({agents,refuse=null}={}) {
 const logged=[],checked=[];
 const db={rpc:async(name,args)=>{
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='check_routine_change') { checked.push(args); return {data:null,error:refuse?{message:refuse}:null}; }
  if(name==='log_routine_edit'||name==='log_routine_change') { if(!logged.some(row=>row.change===args.change)) logged.push({...args,rpc:name}); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
 return {db,logged,checked};
}
const plain=({change,...row})=>{ assert.match(change,/^[0-9a-f-]{36}$/); return row; };
const rows=[
 {agent:ads,name:'Meta Ads',connection:'f0000000-0000-0000-0000-000000000011',profile:adsProfile,main:false,own:true},
 {agent:seo,name:'SEO',connection:'f0000000-0000-0000-0000-000000000021',profile:seoProfile,main:false,own:true},
];

test('how a Routine runs is changed as the reader, checked against what the Agent has, and logged once with the parts it changed', async () => {
 const fake=await twoAgents();
 try {
  const {changeAgentRoutine,readRoutineChoices}=await import('../lib/agent-routines.mjs');
  fake.settings.cronTargets=[{id:'telegram',name:'Telegram',home_target_set:true,home_env_var:null},{id:'discord',name:'Discord',home_target_set:false,home_env_var:null}];
  const {db,logged,checked}=session({agents:rows});
  const {routine}=await changeAgentRoutine(db,{company,agent:ads,action:'create',name:'Ads summary',prompt:'Summary',schedule:'0 9 * * *'});
  const {routine:first}=await changeAgentRoutine(db,{company,agent:ads,action:'create',name:'Collect',prompt:'Collect',schedule:'0 8 * * *'});
  const {routine:theirs}=await changeAgentRoutine(db,{company,agent:seo,action:'create',name:'Rankings',prompt:'Rankings',schedule:'0 11 * * 1'});
  const job=()=>fake.settings.cron.get(adsProfile).find(each=>each.id===routine.id);
  // What the form offers: the toolsets the Agent has on, the channels connected to the Engine, and its own Routines.
  const choices=await readRoutineChoices(db,{company,agent:ads,access:async()=>({entries:[]})});
  assert.equal(choices.state,'found');
  assert.ok(choices.toolsets.some(toolset=>toolset.name==='web'&&toolset.label));
  assert.deepEqual(choices.targets,[{id:'telegram',name:'Telegram',ready:true},{id:'discord',name:'Discord',ready:false}]);
  assert.deepEqual(choices.routines.map(each=>each.name),['Ads summary','Collect']);

  const options=await changeAgentRoutine(db,{company,agent:ads,action:'options',routine:routine.id,options:{repeat:3,effort:'high',toolsets:['web'],alsoTo:['telegram'],failuresTo:'bot-chat',after:[first.id]}});
  assert.equal(options.state,'done');
  assert.deepEqual([job().repeat.times,job().reasoning_effort,job().enabled_toolsets,job().deliver,job().failure_deliver,job().context_from],[3,'high',['web'],'telegram','bot-chat',[first.id]]);
  assert.deepEqual(plain(logged.at(-1)),{c:company,agent:ads,act:'routine_options_changed',routine:'Ads summary',value:'repeat effort toolsets also_to failures_to after',stored:true,routine_id:routine.id,rpc:'log_routine_edit'});
  // Only the parts that differ are sent and named; the same again writes and logs nothing.
  const count=logged.length; const puts=()=>fake.settings.managementRequests.filter(request=>request.method==='PUT').length; const before=puts();
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'options',routine:routine.id,options:{repeat:3,effort:'high'}})).state,'done');
  assert.equal(puts(),before); assert.equal(logged.length,count);
  await changeAgentRoutine(db,{company,agent:ads,action:'options',routine:routine.id,options:{repeat:3,effort:'low',watchUrl:'https://example.com/pricing'}});
  assert.equal(plain(logged.at(-1)).value,'effort watch');
  // A toolset the Agent does not have on, a channel with no home chat or not connected, a Routine of another Agent's or
  // the Routine itself, and a shape that is no option are refused before anything is written.
  const refusals=[[{toolsets:['not_a_toolset']},'toolsetUnknown'],[{alsoTo:['discord']},'targetUnknown'],[{failuresTo:'slack'},'targetUnknown'],
   [{after:[theirs.id]},'invalid'],[{after:[routine.id]},'invalid'],[{folder:'/tmp'},'invalid'],[{repeat:0},'invalid']];
  const sent=puts(); const kept=logged.length;
  for(const [change,state] of refusals) assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'options',routine:routine.id,options:change})).state,state,JSON.stringify(change));
  assert.equal(puts(),sent); assert.equal(logged.length,kept);
  // A failure notice kept on the task, or sent to the team chat, needs no channel.
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'options',routine:routine.id,options:{failuresTo:'local'}})).state,'done');
  // A one-time Routine is made, checked and logged with its moment.
  const moment=new Date(Date.now()+2*864e5).toISOString().replace(/\.\d{3}Z$/,'Z');
  const once=await changeAgentRoutine(db,{company,agent:ads,action:'create',name:'Launch',prompt:'Post the launch',schedule:moment});
  assert.equal(once.state,'done'); assert.equal(once.routine.schedule.kind,'once');
  assert.deepEqual([plain(logged.at(-1)).act,plain(logged.at(-1)).schedule],['routine_created',moment]);
  for(const row of logged) assert.ok(checked.some(each=>each.act===row.act&&each.routine===row.routine),row.act);
  // A Contributor or a Viewer changes nothing: the database refuses before the Engine is read.
  const contributor=session({agents:rows,refuse:'routineNotAllowed'});
  const reads=fake.settings.managementRequests.length;
  assert.equal((await changeAgentRoutine(contributor.db,{company,agent:ads,action:'options',routine:routine.id,options:{repeat:9}})).state,'notAllowed');
  assert.ok(!fake.settings.managementRequests.slice(reads).some(request=>request.method==='PUT'||String(request.path).startsWith('/api/tools')));
  assert.deepEqual(contributor.logged,[]);
 } finally { await fake.close(); }
});

test('a Routine made from a blueprint is checked before the Engine is read, sent to the team chat when asked, and logged once', async () => {
 const fake=await twoAgents();
 try {
  const {changeAgentRoutine,readRoutineBlueprints}=await import('../lib/agent-routines.mjs');
  const {db,logged,checked}=session({agents:rows});
  const listed=await readRoutineBlueprints(db,{company,agent:ads});
  assert.equal(listed.state,'found');
  assert.deepEqual(listed.blueprints.map(each=>each.key),['morning-brief','important-mail','custom-reminder']);
  assert.equal((await readRoutineBlueprints(session({agents:[rows[1]]}).db,{company,agent:ads})).state,'missing');
  let opened=0;
  const made=await changeAgentRoutine(db,{company,agent:ads,action:'blueprint',blueprint:'custom-reminder',values:{what:'post the weekly numbers',time:'16:00',recurrence:'weekdays'},
   timezone:'Africa/Cairo',toTeamChat:true,openTeamChat:async()=>{ opened++; fake.settings.botChats.set(adsProfile,{id:'bot_ads'}); return 'found'; }});
  assert.equal(made.state,'done');
  const job=fake.settings.cron.get(adsProfile)[0];
  assert.deepEqual([job.name,job.prompt,job.schedule.expr,job.timezone,job.deliver],['Custom reminder','Remind the user: post the weekly numbers','0 16 * * 1-5','Africa/Cairo','bot-chat']);
  assert.equal(opened,1);
  assert.deepEqual(logged.map(plain).map(row=>[row.act,row.routine,row.schedule,row.routine_id]),[['routine_blueprint_used','Custom reminder',null,job.id],['routine_team_chat_on','Custom reminder',null,job.id]]);
  assert.deepEqual(checked[0],{c:company,agent:ads,act:'routine_blueprint_used',routine:'custom-reminder',schedule:null},'the Role is checked with the blueprint\'s key before the Engine is read');
  // Its result kept on the task when the team chat is not asked for.
  await changeAgentRoutine(db,{company,agent:ads,action:'blueprint',blueprint:'morning-brief',values:{time:'07:00'},timezone:null,toTeamChat:false});
  assert.equal(fake.settings.cron.get(adsProfile)[1].deliver,'local');
  // A slot the Engine refuses says why, and nothing is logged; an unknown blueprint is missing.
  const count=logged.length;
  const refused=await changeAgentRoutine(db,{company,agent:ads,action:'blueprint',blueprint:'morning-brief',values:{time:'7am'}});
  assert.equal(refused.state,'refused'); assert.match(refused.reason,/invalid time/);
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'blueprint',blueprint:'nothing-here',values:{}})).state,'missing');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'blueprint',blueprint:'morning-brief',values:'07:00'})).state,'invalid');
  assert.equal((await changeAgentRoutine(db,{company,agent:ads,action:'blueprint',blueprint:'morning-brief',values:{},timezone:'Mars/Base'})).state,'zoneUnknown');
  assert.equal(logged.length,count);
  // A Contributor is refused before the Engine's catalog is read.
  const contributor=session({agents:rows,refuse:'routineNotAllowed'});
  const reads=fake.settings.managementRequests.length;
  assert.equal((await changeAgentRoutine(contributor.db,{company,agent:ads,action:'blueprint',blueprint:'morning-brief',values:{}})).state,'notAllowed');
  assert.equal(fake.settings.managementRequests.length,reads);
 } finally { await fake.close(); }
});

test('a one-time run chosen on the person\'s clock is the moment in UTC, read back as that day and time, and says "Once"', async () => {
 const {cronOf,onceFormOf,scheduleLabel}=await import('../lib/routine-schedule.mjs');
 const zone=process.env.TZ;
 process.env.TZ='Africa/Cairo';
 try {
  // Cairo is two hours ahead of UTC in December.
  assert.equal(cronOf({kind:'once',date:'2026-12-20',h:9,m:0}),'2026-12-20T07:00:00Z');
  assert.deepEqual(onceFormOf('2026-12-20T07:00:00Z'),{kind:'once',date:'2026-12-20',h:9,m:0});
  assert.deepEqual(onceFormOf('2026-12-20T23:30:00+00:00'),{kind:'once',date:'2026-12-21',h:1,m:30});
  for(const form of [{kind:'once',date:'2026-02-30',h:9,m:0},{kind:'once',date:'20-12-2026',h:9,m:0},{kind:'once',date:'2026-12-20',h:24,m:0}]) assert.equal(cronOf(form),null,JSON.stringify(form));
  assert.equal(onceFormOf('soon'),null);
  const t=(key)=>({routineOnce:'Once'})[key]??key;
  assert.equal(scheduleLabel(t,{kind:'once',expr:null,display:'once at 2026-12-20 07:00'}),'Once');
 } finally { if(zone===undefined) delete process.env.TZ; else process.env.TZ=zone; }
});
