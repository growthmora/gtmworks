import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { startAfterTool, actsDue, adoptAgentActs, agentRemovalTool, agentRoutineTool, agentSettingTool, agentWebhookTool, giveAppsTool } from '../lib/agent-acts.mjs';
import { keepMadeAgents } from '../lib/made-agents.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';


// #1134 (spec #1124) against the Hermes wire fake: gtmworks reads the plugin's record of the acts a Turn carried out and
// asks the database to write the Activity log row naming the Administrator: an Agent's setting changed, an Agent given
// its Apps, a Routine put on it, an Agent removed. The slow check writes an act no Turn saw, and each profile's saves.
const company='10000000-0000-0000-0000-000000000134';
const main=companyProfile(company);
const owner='20000000-0000-0000-0000-000000000001';
const agent='a1340000-0000-0000-0000-000000000001';
const agentProfile=`ag-${'a1340000-0000-0000-0000-000000000001'.replaceAll('-','')}`;
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});

/** The main Agent's profile with gtmworks's plugin loaded, and an Agent of the team called SEO. */
async function withPlugin(fake) {
 const config=profileConfig(main);
 assert.equal((await provideProfile(install(fake),{name:main,soul:'',config})).state,'configured');
 fake.settings.profiles.set(agentProfile,{soul:'You write the blog.',provider:'anthropic',model:'claude-sonnet-4-6',
  key:'test-only-key',config:{agent:{reasoning_effort:'low'},memory:{write_approval:false},skills:{write_approval:false}},
  credentials:{},display_name:'SEO',description:'Writes the blog.',description_auto:true,bot_title:null});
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
  if(name==='record_main_agent_setting'||name==='record_main_agent_app'||name==='record_main_agent_routine'||name==='record_main_agent_routine_team_chat'||name==='record_main_agent_webhook'||name==='record_main_agent_webhook_sent'||name==='record_main_agent_routine_after') {
   if(unknown.has(args.agent)&&!adopted.has(agentProfile)) return {data:null,error:{code:'P0002'}};
   if(written.has(args.act)) return {data:false,error:null};
   written.add(args.act); return {data:true,error:null};
  }
  return {data:null,error:null};
 }};
}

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
 const acts=[act(1,'klaviyo','working'),act(2,'meta-ads','sign_in',{old:'made'}),act(3,'meta-ads','had'),act(4,'../etc','working'),act(5,'odoo','working',{session:'other'})];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}};
 const db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'given-1'}});
 assert.deepEqual(db.calls.filter(call=>call.name==='record_main_agent_app').map(call=>call.args),[
  {c:company,act:acts[0].id,actor:owner,agent,app_key:'klaviyo',waiting:false,acted_at:1764590000,made:false},
  {c:company,act:acts[1].id,actor:owner,agent,app_key:'meta-ads',waiting:true,acted_at:1764590000,made:true},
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
 const listed={profile:agentProfile,name:'SEO'};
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

test('an act on a webhook is written with its name and what was done, the main Agent\'s own too, and a malformed one is passed over (#5330)', async () => {
 const act=(seq,setting,old,value,extra={})=>({seq,id:`${String(seq).padStart(2,'0')}${'f'.repeat(30)}`,tool:agentWebhookTool,session:'hooks',person:owner,
  agent_profile:agentProfile,agent_name:'SEO',setting,old,new:value,old_chars:null,new_chars:null,at:1764590000+seq,...extra});
 const acts=[act(1,'payments','made','full'),act(2,'leads','changed','prompt,filters',{agent_profile:main,agent_name:'Lead'}),act(3,'payments','secret_copied','',{agent_name:''}),
  act(4,'Bad Name','made','full'),act(5,'payments','sold','full'),act(6,'payments','made','full',{agent_profile:`co-${'9'.repeat(32)}`})];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}};
 const db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'hooks'}});
 const row=(seq,values)=>({c:company,act:acts[seq-1].id,actor:owner,acted_at:1764590000+seq,...values});
 assert.deepEqual(db.calls.filter(call=>call.name==='record_main_agent_webhook').map(call=>call.args),[
  row(1,{agent,webhook:'payments',did:'made',detail:'full'}),row(2,{agent:null,webhook:'leads',did:'changed',detail:'prompt,filters'}),
  row(3,{agent,webhook:'payments',did:'secret_copied',detail:''})]);
 assert.equal(read.written,3); assert.equal(read.cursor,6);
});

test('a webhook\'s secret put into Vercel is written with the project, the variable and its environments, and one that names anything else is passed over (#5331)', async () => {
 const act=(seq,old,value)=>({seq,id:`${String(seq).padStart(2,'0')}${'e'.repeat(30)}`,tool:agentWebhookTool,session:'sends',person:owner,agent_profile:agentProfile,agent_name:'SEO',
  setting:'payments',old,new:value,old_chars:null,new_chars:null,at:1764590000+seq});
 const acts=[act(1,'secret_sent','shop.site/WEBHOOK_SECRET/production,preview'),act(2,'address_sent','acme/shop/URL/preview'),act(3,'secret_sent','shop/A/staging'),act(4,'secret_sent','a/b/shop/A/preview'),act(5,'secret_sent',null),act(6,'secret_unsure','shop/A/preview')];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}}, db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'sends'}});
 const row=(seq,values)=>({c:company,act:acts[seq-1].id,actor:owner,agent,webhook:'payments',acted_at:1764590000+seq,...values});
 assert.deepEqual(db.calls.filter(call=>call.name.startsWith('record_main_agent_webhook')).map(call=>[call.name,call.args]),[
  ['record_main_agent_webhook_sent',row(1,{did:'secret_sent',project:'shop.site',variable:'WEBHOOK_SECRET',environments:['production','preview']})],
  ['record_main_agent_webhook_sent',row(2,{did:'address_sent',project:'acme/shop',variable:'URL',environments:['preview']})],
  ['record_main_agent_webhook_sent',row(6,{did:'secret_unsure',project:'shop',variable:'A',environments:['preview']})]]);
 assert.deepEqual([read.written,read.cursor],[3,6]);
});

// #1568 (ADR 0062): a save an Agent made by itself (a Skill learned, improved or removed, a note saved to its memory) is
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

test('a Team chat\'s live read asks for the acts once a team tool\'s call is done, as its Turn ends, and at the end of a Turn whose Steps were never told (#4607)', () => {
  const due = actsDue();
  const view = (...steps) => ({ run: 't-1', steps: steps.map(([tool, state]) => ({ tool, state })), now: null });
  const made = agentSettingTool;
  assert.deepEqual([view(), view(['web_search', 'done']), { delta: 'Done.' }, { end: 'ended', run: 't-1' }].map(due), [false, false, false, false], 'a Turn that called none of them reads nothing');
  assert.deepEqual([view(), view([made, 'started']), view([made, 'done']), view([made, 'done']), { end: 'ended', run: 't-2' }].map(due), [false, false, true, false, true]);
  assert.deepEqual([{ end: 'ended', run: 't-3' }, view(), { end: 'ended', run: 't-4' }].map(due), [true, false, false], 'what a Turn called is not known when only its end is told');
  const ended = (at, tool) => ({ change: { run: 't-1', now: null, ended: { at, step: { tool, state: 'done' } } } });
  assert.deepEqual([view(), ended(0, 'web_search'), ended(1, made), ended(2, 'web_search'), ended(3, made), { end: 'ended', run: 't-1' }].map(due), [false, false, true, false, true, true], 'a call told as a change counts as one in a view (#5542)');
  assert.equal(due({ end: 'unreachable' }), false);
});

test('what a Routine starts after, set or removed, is written once under the Administrator, the main Agent\'s own Routine too, and an act that is neither is passed over (#5424)', async () => {
 const act=(seq,setting,old,value,extra={})=>({seq,id:`${String(seq).padStart(2,'0')}${'d'.repeat(30)}`,tool:startAfterTool,session:'waits',person:owner,agent_profile:main,agent_name:'Lead',
  setting,old,new:value,old_chars:null,new_chars:null,at:1764590000+seq,...extra});
 const acts=[act(1,'Daily plan','set','a1b2c3d4e5f6'),act(2,'Report','removed','0a0b0c0d0e0f',{agent_profile:agentProfile,agent_name:'SEO'}),act(3,'Daily plan','swapped','a1b2c3d4e5f6'),
  act(4,'Daily plan','set','Nora'),act(5,' ','set','a1b2c3d4e5f6'),act(6,'Daily plan','set','a1b2c3d4e5f6',{agent_profile:`co-${'9'.repeat(32)}`}),act(7,'Daily ads '.repeat(30),'set','a1b2c3d4e5f6')];
 const on={plugin:{agentActs:async({after})=>({state:'found',acts:acts.filter(one=>one.seq>after)})}}, db=adopting();
 const read=await adoptAgentActs(db,{company,from:{on,session:'waits'}});
 const row=(seq,values)=>({c:company,act:acts[seq-1].id,actor:owner,acted_at:1764590000+seq,...values});
 assert.deepEqual(db.calls.filter(call=>call.name==='record_main_agent_routine_after').map(call=>call.args),[
  row(1,{agent:null,routine:'Daily plan',routine_id:'a1b2c3d4e5f6',did:'set'}),row(2,{agent,routine:'Report',routine_id:'0a0b0c0d0e0f',did:'removed'}),
  row(7,{agent:null,routine:'Daily ads '.repeat(20),routine_id:'a1b2c3d4e5f6',did:'set'})]);
 assert.deepEqual([read.written,read.cursor],[3,7]);
});
