import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { adoptAgentActs, agentRemovalTool, agentRoutineTool, agentSettingTool, giveAppsTool } from '../lib/agent-acts.mjs';
import { keepMadeAgents } from '../lib/made-agents.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { readRunEvents, startSessionRun } from '../lib/engine/runs.mjs';
import { liveLines } from '../lib/live-steps.mjs';
// The worker's read of the Company's Agents for their own saves (#1568): none besides the main Agent here.
const noAgents=()=>{ const asked={select:()=>asked,eq:async()=>({data:[],error:null})}; return asked; };


// #1134 (spec #1124) against the Hermes wire fake: an Administrator's private Conversation with the main Agent has its
// session marked, its Run calls gtmworks's plugin tool to change another Agent's setting, the Agent's own profile holds
// the new value, and gtmworks reads the plugin's record of the act and asks the database to write the Activity log row
// naming the Administrator. An unmarked session (a Manager's Conversation, a Team chat) and one marked for App sign-ins
// alone (an Owner's Conversation with another Agent, #1133) are refused and change nothing; a
// key the managed configuration holds is refused with its reason. The slow check writes an act the Conversation did not
// see.
const company='10000000-0000-0000-0000-000000000134';
const main=companyProfile(company);
const owner='20000000-0000-0000-0000-000000000001';
const agent='a1340000-0000-0000-0000-000000000001';
const agentProfile=`ag-${'a1340000-0000-0000-0000-000000000001'.replaceAll('-','')}`;
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const asked={agent:'SEO',setting:'agent.reasoning_effort',value:'high'};

/** The main Agent's profile with gtmworks's plugin loaded, and an Agent of the team called SEO. */
async function withPlugin(fake) {
 const config=profileConfig(main);
 assert.equal((await provideProfile(install(fake),{name:main,soul:'',config})).state,'configured');
 fake.settings.bundledPlugin=true;
 fake.settings.profiles.set(agentProfile,{soul:'You write the blog.',provider:'anthropic',model:'claude-sonnet-4-6',
  key:'test-only-key',config:{agent:{reasoning_effort:'low'},memory:{write_approval:false},skills:{write_approval:false}},
  credentials:{},display_name:'SEO',description:'Writes the blog.',description_auto:true,bot_title:null});
 fake.settings.settingAsks=input=>input.startsWith('Change')?asked:null;
}
/** The database the acts ask: it records each call and writes an act once, as record_main_agent_setting does. */
function adopting({unknown=new Set()}={}) {
 const calls=/** @type {any[]} */([]); const written=new Set(); const adopted=new Set();
 return {calls,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
  calls.push({name,args});
  if(name==='adopt_engine_agents') {
   for(const profile of args.profiles) adopted.add(profile.profile);
   return {data:unknown.has(agent)?[agent]:[],error:null};
  }
  if(name==='record_main_agent_removal') {
   if(written.has(args.act)) return {data:false,error:null};
   written.add(args.act); return {data:true,error:null};
  }
  if(name==='record_main_agent_setting'||name==='record_main_agent_app'||name==='record_main_agent_routine'||name==='record_main_agent_routine_team_chat') {
   if(unknown.has(args.agent)&&!adopted.has(agentProfile)) return {data:null,error:{code:'P0002'}};
   if(written.has(args.act)) return {data:false,error:null};
   written.add(args.act); return {data:true,error:null};
  }
  return {data:null,error:null};
 }};
}
/** Plays one Run to its end, as the live read follows it. */
async function played(fake,run) {
 const lines=[]; for await(const line of liveLines(run,readRunEvents({...install(fake),profile:main,run}),{reply:true})) lines.push(line);
 return lines;
}
/** A marked session's Run asking the settings tool, and the tool's answer in the session. */
async function settingRun(fake,session,input='Change the SEO agent') {
 const run=/** @type {string} */(await startSessionRun({...install(fake),profile:main,session,input,idempotencyKey:`setting-${crypto.randomUUID()}`}));
 const lines=await played(fake,run);
 const answer=fake.settings.sessions.get(session)?.messages.filter(message=>message.role==='tool').at(-1);
 return {run,lines,answer:answer?JSON.parse(String(answer.content)):null};
}

test('a marked session changes another Agent\'s setting, the profile holds it, and the act names the Administrator', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  const {lines,answer}=await settingRun(fake,session);
  assert.deepEqual(lines.filter(line=>'steps' in line).at(-1)?.steps,[{tool:agentSettingTool,preview:'SEO agent.reasoning_effort',state:'done'}]);
  assert.deepEqual([answer?.success,answer?.agent,answer?.old,answer?.new,answer?.changed],[true,'SEO','low','high',true]);
  assert.equal(fake.settings.profiles.get(agentProfile)?.config?.agent?.reasoning_effort,'high','the Agent\'s own profile holds the new value');
  assert.equal(fake.settings.settingActs.length,1);
  // Only this session's acts are read for a Conversation's live write, and the database is asked for the one row.
  assert.deepEqual(await on?.plugin.agentActs({session:`gtmworks-${crypto.randomUUID()}`}),{state:'found',acts:[]});
  const db=adopting();
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on, session}}),{written:1,cursor:1,removed:[],added:[],unread:[]});
  const [call]=db.calls;
  assert.equal(call.name,'record_main_agent_setting');
  assert.ok(call.args.acted_at>0,'the act\'s own time is passed, so the role they held then is known');
  const {acted_at,...sent}=call.args;
  assert.deepEqual({...sent,act:'<the plugin\'s id>'},{c:company,act:'<the plugin\'s id>',actor:owner,
   agent,setting:'agent.reasoning_effort',old_value:'low',new_value:'high',field:null});
  assert.match(String(call.args.act),/^[0-9a-f]{32}$/);
  // The plugin's id writes the row once, however often the record is read.
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on, session}}),{written:0,cursor:1,removed:[],added:[],unread:[]});
 } finally { await fake.close(); }
});

test('a Manager\'s Conversation, a Team chat and an Owner\'s Conversation with another Agent are refused with the reason, and nothing changes', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const before=structuredClone(fake.settings.profiles.get(agentProfile));
  // A Manager's private Conversation is never marked (the send names only an active Owner's); a Team chat is shared.
  const managerSession=`gtmworks-manager-${crypto.randomUUID()}`;
  const teamChat=`local-${crypto.randomUUID().replaceAll('-','')}`;
  fake.settings.botChats.set(main,{id:teamChat,title:'Bot Chat'});
  fake.settings.sessions.set(teamChat,{profile:main,messages:[]});
  assert.deepEqual((await (await companyEngine(company))?.on(main)?.plugin.agentActs({session:teamChat})),{state:'found',acts:[]});
  // An Owner's Conversation with another Agent is marked for App sign-ins alone (#1133), which lets no team tool.
  const otherAgent=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await (await companyEngine(company))?.on(main)?.plugin.markOwner({session:otherAgent,person:owner,tools:['connections']}))?.state,'marked');
  for(const session of [managerSession,teamChat,otherAgent]) {
   const {lines,answer}=await settingRun(fake,session);
   assert.deepEqual(lines.filter(line=>'steps' in line).at(-1)?.steps?.map(step=>step.state),['failed'],'the tool refuses');
   assert.match(answer?.error,/Only an Administrator of this Company can change an Agent's settings/);
  }
  assert.deepEqual(fake.settings.profiles.get(agentProfile),before,'no setting changed');
  assert.deepEqual(fake.settings.settingActs,[],'no act is recorded');
  const db=adopting();
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on:(await companyEngine(company))?.on(main),session:teamChat}}),{written:0,cursor:0,removed:[],added:[],unread:[]});
  assert.deepEqual(db.calls,[]);
 } finally { await fake.close(); }
});

test('a held setting and an unknown Agent are refused, and the slow check writes an act a Conversation did not see', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  await on?.plugin.markOwner({session,person:owner});
  fake.settings.settingAsks=()=>({agent:'SEO',setting:'platform_toolsets',value:'web'});
  const held=await settingRun(fake,session);
  assert.match(held.answer?.error,/holds this setting for every Agent/);
  fake.settings.settingAsks=()=>({agent:'Nobody',setting:'model',value:'anthropic/claude-sonnet-4-6'});
  const unknown=await settingRun(fake,session);
  assert.match(unknown.answer?.error,/No Agent named Nobody/);
  assert.deepEqual(fake.settings.settingActs,[],'a refusal records nothing');
  // An act the Conversation's live read missed is written by the slow check, with the Administrator it named.
  fake.settings.settingActs.push({seq:1,id:'0123456789abcdef0123456789abcdef',tool:agentSettingTool,session,
   person:owner,agent_profile:agentProfile,agent_name:'SEO',setting:'agent.reasoning_effort',old:'low',new:'high',old_chars:null,new_chars:null,at:1});
  const db=adopting();
  const rows=[{company_id:company,profile:main}];
  const worker={from:noAgents,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>name==='engine_tools_due'?{data:rows,error:null}:db.rpc(name,args)};
  const memory={drift:0}; const now=()=>1_800_000_000_000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:1});
  assert.deepEqual(db.calls.filter(call=>call.name==='record_main_agent_setting').map(call=>call.args.actor),[owner]);
 } finally { await fake.close(); }
});

test('the slow check reads every page of the plugin\'s record, not only its newest', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  // More acts than one page, as if the worker was away while they were carried out.
  for(let n=1;n<=201;n++) fake.settings.settingActs.push({seq:n,id:String(n).padStart(32,'0'),tool:agentSettingTool,
   session:`away-${n}`,person:owner,agent_profile:agentProfile,agent_name:'SEO',setting:'agent.reasoning_effort',
   old:'low',new:'high',old_chars:null,new_chars:null,at:n});
  const on=(await companyEngine(company))?.on(main);
  const db=adopting();
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on}}),{written:201,cursor:201,removed:[],added:[],unread:[]},'both pages are read');
  assert.equal(db.calls.filter(call=>call.name==='record_main_agent_setting').length,201);
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on},since:201}),{written:0,cursor:201,removed:[],added:[],unread:[]},'and the cursor leaves nothing behind');
 } finally { await fake.close(); }
});

test('an act whose Agent was made before its row was adopted is written after the Agent is added', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  // The Engine holds the made Agent, but gtmworks has no row for it yet: record_main_agent_setting answers P0002.
  fake.settings.settingActs.push({seq:1,id:'6123456789abcdef0123456789abcdef',tool:agentSettingTool,session:'unwatched',
   person:owner,agent_profile:agentProfile,agent_name:'SEO',setting:'agent.reasoning_effort',old:'low',new:'high',
   old_chars:null,new_chars:null,at:1});
  const on=(await companyEngine(company))?.on(main);
  const db=adopting({unknown:new Set([agent])});
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on}}),{written:1,cursor:1,removed:[],added:[agent],unread:[]},'the act is written after the Agent is added');
  assert.deepEqual(db.calls.map(call=>call.name),['record_main_agent_setting','adopt_engine_agents','record_main_agent_setting']);
  assert.equal(db.calls[1].args.owner,null,'the Agent is adopted as the slow check does, naming no one');
 } finally { await fake.close(); }
});

test('a made-Agents read that fails leaves the act for the next pass, and a later read writes it', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  fake.settings.settingActs.push({seq:1,id:'7123456789abcdef0123456789abcdef',tool:agentSettingTool,session:'unwatched',
   person:owner,agent_profile:agentProfile,agent_name:'SEO',setting:'agent.reasoning_effort',old:'low',new:'high',
   old_chars:null,new_chars:null,at:1});
  const real=(await companyEngine(company))?.on(main);
  assert.ok(real);
  let readable=false;
  const on={plugin:{agentActs:options=>real.plugin.agentActs(options),
   madeAgents:async()=>readable?real.plugin.madeAgents():{state:'unreachable'}}};
  const db=adopting({unknown:new Set([agent])});
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on}}),{written:0,cursor:0,removed:[],added:[],unread:null},'a failed read is not an Agent that will never exist');
  readable=true;
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on}}),{written:1,cursor:1,removed:[],added:[agent],unread:[]},'the next read adopts the Agent and writes the act');
 } finally { await fake.close(); }
});

// #1136: the main Agent removed an Agent for an Administrator. The plugin deleted its profile and kept the act; gtmworks
// reads it and asks the database to remove the Agent's row and its Conversations and write the Activity log row naming
// the Administrator, once by the plugin's id, and the live read is told which Agent left so the page draws itself again.
test('a removal act asks the database to remove the Agent once, naming the Administrator, and says which Agent left', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  fake.settings.settingActs.push({seq:1,id:'8123456789abcdef0123456789abcdef',tool:agentRemovalTool,session:'owner-session',
   person:owner,agent_profile:agentProfile,agent_name:'SEO',setting:'removed',old:null,new:null,old_chars:null,new_chars:null,at:1_800_000_000});
  const on=(await companyEngine(company))?.on(main);
  const db=adopting();
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on,session:'owner-session'}}),{written:1,cursor:1,removed:[agent],added:[],unread:[]});
  assert.deepEqual(db.calls,[{name:'record_main_agent_removal',args:{c:company,act:'8123456789abcdef0123456789abcdef',
   actor:owner,agent,agent_name:'SEO',acted_at:1_800_000_000}}]);
  assert.deepEqual(await adoptAgentActs(db,{company,from:{on,session:'owner-session'}}),{written:0,cursor:1,removed:[],added:[],unread:[]},'read again, it is not removed twice');
 } finally { await fake.close(); }
});

test('an App the main Agent gave is written as the Apps screen\'s row, waiting or working, with the Administrator (#1135)', async () => {
 const act=(seq,setting,state,extra={})=>({seq,id:`${String(seq).padStart(2,'0')}${'c'.repeat(30)}`,tool:giveAppsTool,session:'given-1',person:owner,
  agent_profile:agentProfile,agent_name:'SEO',setting,old:null,new:state,old_chars:null,new_chars:null,at:1764590000,...extra});
 const acts=[act(1,'klaviyo','working'),act(2,'meta-ads','sign_in'),act(3,'meta-ads','had'),act(4,'../etc','working'),act(5,'odoo','working',{session:'other'})];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}};
 const db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'given-1'}});
 assert.deepEqual(db.calls.filter(call=>call.name==='record_main_agent_app').map(call=>call.args),[
  {c:company,act:acts[0].id,actor:owner,agent,app_key:'klaviyo',waiting:false,acted_at:1764590000},
  {c:company,act:acts[1].id,actor:owner,agent,app_key:'meta-ads',waiting:true,acted_at:1764590000},
 ],'one row per App given in this session; a state the plugin never records and a name no App has are passed over');
 assert.equal(read.cursor,5,'the reader reads past what it passes over');
});

// #1353: the make tool keeps an act of its own, naming the Administrator whose ask it was, before the Apps the new Agent
// starts with are given and before its answer reaches the session. Whichever read comes first adds the Agent from it
// naming that Administrator, so the Activity log and the Agent's requester name them, and the live read is told which
// Agent it added, so the sidebar shows it without a reload.
test('the make tool\'s act adds the Agent naming the Administrator, before the act of the App it starts with', async () => {
 const madeAct={seq:1,id:`01${'d'.repeat(30)}`,tool:'gtmworks_make_agent',session:'asked-1',person:owner,agent_profile:agentProfile,
  agent_name:'SEO',setting:'made',old:null,new:null,old_chars:null,new_chars:null,at:1764590000};
 const given={seq:2,id:`02${'d'.repeat(30)}`,tool:giveAppsTool,session:'asked-1',person:owner,agent_profile:agentProfile,
  agent_name:'SEO',setting:'meta-ads',old:null,new:'sign_in',old_chars:null,new_chars:null,at:1764590000};
 const listed={profile:agentProfile,name:'SEO',speciality:'Writes the blog.'};
 let readable=false;
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:[madeAct,given].filter(one=>one.seq>after)}),
  madeAgents:async()=>readable?{state:'found',agents:[listed]}:{state:'unreachable'}}};
 const db=adopting({unknown:new Set([agent])});
 assert.deepEqual(await adoptAgentActs(db,{company,from:{on,session:'asked-1'}}),{written:0,cursor:0,removed:[],added:[],unread:null},
  'an Engine whose list cannot be read now leaves the act for the next read, and the live read does not wait to list it');
 assert.deepEqual(await adoptAgentActs(db,{company,from:{on,session:'asked-1'},pending:true}),{written:0,cursor:0,removed:[],added:[],unread:[agentProfile]},
  'the slow check is told which Agent\'s make act is still unread');
 assert.deepEqual(db.calls,[]);
 readable=true;
 assert.deepEqual(await adoptAgentActs(db,{company,from:{on,session:'asked-1'}}),{written:1,cursor:2,removed:[],added:[agent],unread:[]});
 assert.deepEqual(db.calls.map(call=>[call.name,call.args.owner??call.args.actor]),[['adopt_engine_agents',owner],['record_main_agent_app',owner]],
  'the Agent is added naming the Administrator, never as one nobody asked for, and its App\'s act is written after it');
 assert.deepEqual(db.calls[0].args.profiles,[listed]);
});

test('an acts read the Engine does not answer says it cannot tell which make acts are unread (#1353 review)', async () => {
 const on={plugin:{agentActs:async()=>({state:'unreachable'}),madeAgents:async()=>({state:'found',agents:[]})}};
 const db=adopting();
 assert.deepEqual(await adoptAgentActs(db,{company,from:{on},pending:true}),{written:0,cursor:0,removed:[],added:[],unread:null});
 assert.deepEqual(db.calls,[]);
});

// #1352: asked for an Agent for recurring work, one Run of the main Agent makes the Agent and puts the Routine on the new
// Agent's own profile with the plugin's routine tool. The new Agent's profile holds the job, the main Agent's holds none,
// the job is listed under the new Agent as Settings › Recurring tasks reads it, the tool's answer names where the result
// goes, and the act is written to the Activity log as Settings' routine_created row, naming the Administrator.
const weekly={agent:'Weekly Reporter',name:'Weekly marketing report',prompt:'Read the board and write a short report of the week.',schedule:'0 9 * * 4',timezone:'Africa/Cairo'};
async function routineRun(fake,session) {
 const run=/** @type {string} */(await startSessionRun({...install(fake),profile:main,session,input:'Weekly report every Thursday',idempotencyKey:`routine-${crypto.randomUUID()}`}));
 const lines=await played(fake,run);
 const answers=(fake.settings.sessions.get(session)?.messages??[]).filter(message=>message.role==='tool').map(message=>JSON.parse(String(message.content)));
 return {lines,answers};
}
test('an Administrator\'s ask for recurring work ends with the Routine on the new Agent\'s profile and none on the main Agent\'s (#1352)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  fake.settings.agentAsks=input=>input.startsWith('Weekly')?{name:'Weekly Reporter',speciality:'Writes the weekly marketing report.',instructions:'Report on the board each week.'}:null;
  fake.settings.teamRoutineAsks=input=>input.startsWith('Weekly')?weekly:null;
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  const {lines,answers}=await routineRun(fake,session);
  assert.deepEqual(lines.filter(line=>'steps' in line).at(-1)?.steps.map(step=>[step.tool,step.state]),[['gtmworks_make_agent','done'],[agentRoutineTool,'done']]);
  const made=fake.settings.agentsMade.at(-1);
  assert.deepEqual((fake.settings.cron.get(made)??[]).map(job=>[job.name,job.schedule.expr,job.timezone,job.deliver]),[['Weekly marketing report','0 9 * * 4','Africa/Cairo','local']]);
  assert.deepEqual(fake.settings.cron.get(main)??[],[],'the main Agent keeps no Routine of the new Agent\'s');
  // Listed under the new Agent, read from its own profile as Settings › Recurring tasks reads each Agent's.
  const listed=await (await companyEngine(company))?.on(made)?.routines.read();
  assert.deepEqual([listed?.state,listed?.routines?.map(routine=>[routine.name,routine.schedule.expr,routine.toTeamChat])],['found',[['Weekly marketing report','0 9 * * 4',false]]]);
  const told=answers.at(-1);
  assert.deepEqual([told.success,told.agent,told.profile,told.delivered_to],[true,'Weekly Reporter',made,'local']);
  assert.match(told.note,/Settings › Recurring tasks/);
  const db=adopting();
  await adoptAgentActs(db,{company,from:{on,session}});
  const recorded=db.calls.filter(call=>call.name==='record_main_agent_routine').map(call=>call.args);
  assert.equal(recorded.length,1);
  assert.deepEqual({...recorded[0],act:undefined,acted_at:undefined},{c:company,act:undefined,actor:owner,
   agent:`${made.slice(3,11)}-${made.slice(11,15)}-${made.slice(15,19)}-${made.slice(19,23)}-${made.slice(23)}`,
   routine:'Weekly marketing report',schedule:'0 9 * * 4',acted_at:undefined});
  assert.match(recorded[0].act,/^[0-9a-f]{32}$/);
 } finally { await fake.close(); }
});

test('a session no Administrator asked in is refused the routine tool, and no Routine is made anywhere (#1352)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  fake.settings.teamRoutineAsks=input=>input.startsWith('Weekly')?{...weekly,agent:'SEO'}:null;
  const on=(await companyEngine(company))?.on(main);
  // A Member's Conversation is never marked; an Administrator's Conversation with another Agent is marked for App sign-ins alone.
  const unmarked=`gtmworks-${crypto.randomUUID()}`;
  const signInOnly=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session:signInOnly,person:owner,tools:['connections']}))?.state,'marked');
  for(const session of [unmarked,signInOnly]) {
   const {answers}=await routineRun(fake,session);
   assert.equal(answers.at(-1)?.success,false);
   assert.match(answers.at(-1)?.error,/Only an Administrator of this Company can put a recurring task on an Agent/);
  }
  assert.deepEqual([...fake.settings.cron.values()].flat(),[]);
  assert.deepEqual(fake.settings.settingActs,[]);
 } finally { await fake.close(); }
});

test('a Routine the main Agent put on an Agent is written as Settings\' routine_created row, and a malformed one is passed over (#1352)', async () => {
 const act=(seq,setting,schedule,extra={})=>({seq,id:`${String(seq).padStart(2,'0')}${'d'.repeat(30)}`,tool:agentRoutineTool,session:'routine-1',person:owner,
  agent_profile:agentProfile,agent_name:'SEO',setting,old:null,new:schedule,old_chars:null,new_chars:null,at:1764590000,...extra});
 const acts=[act(1,'Weekly report','0 9 * * 4'),act(2,'','0 9 * * 4'),act(3,'Daily','every day'),act(4,'Other','0 9 * * *',{session:'other'})];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}};
 const db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'routine-1'}});
 assert.deepEqual(db.calls.filter(call=>call.name==='record_main_agent_routine').map(call=>call.args),[
  {c:company,act:acts[0].id,actor:owner,agent,routine:'Weekly report',schedule:'0 9 * * 4',acted_at:1764590000}]);
 assert.equal(read.cursor,4);
});

test('a Routine the main Agent sent to the team chat is written as Settings\' routine_created row, then its routine_team_chat_on row (#1547)', async () => {
 const act=(seq,setting,old,value)=>({seq,id:`${String(seq).padStart(2,'0')}${'e'.repeat(30)}`,tool:agentRoutineTool,session:'routine-2',person:owner,
  agent_profile:agentProfile,agent_name:'SEO',setting,old,new:value,old_chars:null,new_chars:null,at:1764590000+seq});
 // The plugin's two acts for one task, then a delivery act of any other shape, which is no act the database takes.
 const acts=[act(1,'Reels ideas',null,'0 10 * * 2'),act(2,'Reels ideas','local','bot-chat'),act(3,'Reels ideas','local','telegram'),
  act(4,'','local','bot-chat'),act(5,'Reels ideas','bot-chat','local')];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}};
 const db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'routine-2'}});
 assert.deepEqual(db.calls.filter(call=>call.name.startsWith('record_main_agent_routine')).map(call=>[call.name,call.args]),[
  ['record_main_agent_routine',{c:company,act:acts[0].id,actor:owner,agent,routine:'Reels ideas',schedule:'0 10 * * 2',acted_at:1764590001}],
  ['record_main_agent_routine_team_chat',{c:company,act:acts[1].id,actor:owner,agent,routine:'Reels ideas',acted_at:1764590002}]]);
 assert.equal(read.written,2);
 assert.equal(read.cursor,5);
});

test('two Agents called by one name are refused the routine tool, as the plugin refuses them, and nothing is made (#1352 review)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const twin=`ag-${'e'.repeat(32)}`;
  fake.settings.profiles.set(twin,{...fake.settings.profiles.get(agentProfile),display_name:'SEO'});
  fake.settings.teamRoutineAsks=input=>input.startsWith('Weekly')?{...weekly,agent:'SEO'}:null;
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  const {answers}=await routineRun(fake,session);
  assert.equal(answers.at(-1)?.success,false);
  assert.match(answers.at(-1)?.error,/Several Agents are called SEO/);
  assert.deepEqual([...fake.settings.cron.values()].flat(),[]);
 } finally { await fake.close(); }
});

// #1568 (ADR 0046): a save an Agent made by itself (a Skill learned, improved or removed, a note saved to its memory) is
// kept by the plugin as an act on that Agent's own profile, with no person (lib/engine/gtmworks-plugin/saves.py). The
// Conversation's live read of that Agent's session, and the slow check of every Agent's profile, ask the database to write
// the Activity log row under the Agent's name (record_agent_save), once however often the act is read.
const saveAct=(seq,held,values)=>({seq,id:`${seq}`.padStart(32,'5'),session:'learned-in',person:'',agent_profile:held,agent_name:'',
 old:null,old_chars:null,new_chars:null,at:1_800_000_000+seq,held,...values});
/** The database the save acts ask: each call recorded, an act written once. */
function saving() {
 const calls=/** @type {any[]} */([]); const written=new Set();
 return {calls,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
  calls.push({name,args});
  if(name!=='record_agent_save') return {data:null,error:null};
  if(written.has(args.act)) return {data:false,error:null};
  written.add(args.act); return {data:true,error:null};
 }};
}

test('an Agent\'s own saves in its Conversation are written once each, under the Agent, by the live read (#1568)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  fake.settings.settingActs.push(
   saveAct(1,agentProfile,{tool:'skill_manage',setting:'faq-tuesday',new:'learned'}),
   saveAct(2,agentProfile,{tool:'skill_manage',setting:'social-post-copy',new:'improved'}),
   saveAct(3,agentProfile,{tool:'skill_manage',setting:'old-hashtags',new:'removed'}),
   saveAct(4,agentProfile,{tool:'memory',setting:'memory',new:'saved'}),
   saveAct(5,agentProfile,{tool:'memory',setting:'user',new:'saved'}),
   // Another session's save, and a save that names another profile than the one it is kept on, are not this read's.
   saveAct(6,agentProfile,{tool:'skill_manage',setting:'elsewhere',new:'learned',session:'another'}),
   saveAct(7,agentProfile,{tool:'skill_manage',setting:'borrowed',new:'learned',agent_profile:main}),
   // A verb or a store this version does not know is passed over.
   saveAct(8,agentProfile,{tool:'memory',setting:'secrets',new:'saved'}),
   saveAct(9,agentProfile,{tool:'skill_manage',setting:'x',new:'forgot'}));
  const on=(await companyEngine(company))?.on(agentProfile);
  const db=saving();
  const read=await adoptAgentActs(db,{company,from:{on,session:'learned-in'}});
  assert.equal(read.written,5);
  assert.deepEqual(db.calls.map(call=>call.args),[
   {c:company,act:'5'.repeat(31)+'1',profile:agentProfile,saved:'skill_learned',name:'faq-tuesday',acted_at:1_800_000_001},
   {c:company,act:'5'.repeat(31)+'2',profile:agentProfile,saved:'skill_improved',name:'social-post-copy',acted_at:1_800_000_002},
   {c:company,act:'5'.repeat(31)+'3',profile:agentProfile,saved:'skill_removed',name:'old-hashtags',acted_at:1_800_000_003},
   {c:company,act:'5'.repeat(31)+'4',profile:agentProfile,saved:'memory_saved',name:'memory',acted_at:1_800_000_004},
   {c:company,act:'5'.repeat(31)+'5',profile:agentProfile,saved:'memory_saved',name:'user',acted_at:1_800_000_005},
  ]);
  assert.ok(db.calls.every(call=>call.name==='record_agent_save'));
  // Read again: the database writes none of them twice.
  assert.equal((await adoptAgentActs(db,{company,from:{on,session:'learned-in'}})).written,0);
  // The main Agent's Conversation reads none of another profile's saves.
  const mainDb=saving();
  await adoptAgentActs(mainDb,{company,from:{on:(await companyEngine(company))?.on(main),session:'learned-in'}});
  assert.deepEqual(mainDb.calls,[]);
 } finally { await fake.close(); }
});

test('the slow check writes the saves of the main Agent and of every Agent of the Company (#1568)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  fake.settings.settingActs.push(
   saveAct(1,main,{tool:'skill_manage',setting:'gtmworks-agents-and-routines',new:'improved',session:'routine-run'}),
   saveAct(2,agentProfile,{tool:'memory',setting:'memory',new:'saved',session:'background'}));
  const db=saving();
  const rows=[{company_id:company,profile:main}];
  const agents=[{profile:main},{profile:agentProfile}];
  const worker={rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>name==='engine_tools_due'?{data:rows,error:null}:db.rpc(name,args),
   from:(/** @type {string} */ table)=>{
    assert.equal(table,'hermes_agents');
    const asked={select:()=>asked,eq:(/** @type {string} */ column,/** @type {string} */ value)=>{ assert.deepEqual([column,value],['company_id',company]); return Promise.resolve({data:agents,error:null}); }};
    return asked;
   }};
  const memory={drift:0,acts:new Map()}; let at=1_800_000_000_000; const now=()=>at;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:2});
  assert.deepEqual(db.calls.filter(call=>call.name==='record_agent_save').map(call=>[call.args.profile,call.args.saved,call.args.name]),
   [[main,'skill_improved','gtmworks-agents-and-routines'],[agentProfile,'memory_saved','memory']]);
  // The next pass reads on from where each profile's read stopped.
  at+=600_000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0});
  assert.equal(db.calls.filter(call=>call.name==='record_agent_save').length,2);
 } finally { await fake.close(); }
});
