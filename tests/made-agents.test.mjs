import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, engineRecord } from './engine-records.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { adoptMadeAgents, keepMadeAgents } from '../lib/made-agents.mjs';
import { adoptAgentActs, madeAgentTool } from '../lib/agent-acts.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { startSessionRun } from '../lib/engine/runs.mjs';
import { startConversationTurn } from '../lib/conversation-start.mjs';
import { forgetTurns, turnEvents } from '../lib/engine/turns.mjs';
import { releaseKeyWaits } from '../lib/company-profiles.mjs';
import { hermesEngine } from '../lib/engine/contract.mjs';
// The worker's read of the Company's Agents for their own saves (#1568): none besides the main Agent here.
const noAgents=()=>{ const asked={select:()=>asked,eq:async()=>({data:[],error:null})}; return asked; };


// #885 against the Hermes wire fake: an Owner's Conversation with the main Agent is marked as an Owner's for the main
// Agent's plugin before its Turn is sent, the Turn calls the plugin's tool, which makes the Agent's profile in the
// Engine, and gtmworks reads the Engine's profiles and asks the database to add the one it lacks, naming the Owner; the
// slow check adds one that was missed, naming no one. Another Agent's Conversation is never marked.
const company='10000000-0000-0000-0000-000000000885';
const main=companyProfile(company);
after(()=>forgetTurns());
const owner='20000000-0000-0000-0000-000000000001';
const lead='a8850000-0000-0000-0000-000000000001';
const faye='a8850000-0000-0000-0000-000000000002';
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
/** An Agent's id, from its own profile's name. @param {string} profile */
const agentOf=profile=>`${profile.slice(3,11)}-${profile.slice(11,15)}-${profile.slice(15,19)}-${profile.slice(19,23)}-${profile.slice(23)}`;
const asked={name:'SEO',speciality:'Writes the blog for search.',instructions:'You write the blog for search.'};
/** A main Agent's profile, with gtmworks's plugin loaded as the install loads it (#1056). */
async function withPlugin(fake) {
 const config=profileConfig(main);
 assert.equal((await provideProfile(install(fake),{name:main,soul:'',config})).state,'configured');
}
/** The database the adoption asks: it records each call and answers the profiles' ids, as adopt_engine_agents does. */
function adopting() {
 const calls=/** @type {any[]} */([]);
 return {calls,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ calls.push({name,args});
  return {data:name==='adopt_engine_agents'?args.profiles.map(one=>agentOf(one.profile)):null,error:null}; }};
}
/** The sender's database, as start_engine_conversation and company_app_agents answer it: an Owner's Conversation with the
 * main Agent, whose session the Engine holds already. */
function sender(session,defaultEffort='medium') {
 return {
  from:(/** @type {string} */ table)=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,
   maybeSingle:async()=>({data:table==='companies'?{default_effort:defaultEffort}:{id:lead},error:null}),
   then:(/** @type {(rows:{data:unknown})=>unknown} */ done)=>done({data:[{id:lead,name:'Lead',is_default:true}]})}; return chain; },
  rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
   if(name==='start_engine_conversation') return {data:{state:'engine',agent:args?.agent??lead,session,note:null,owner:true},error:null};
   if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:main,main:true,own:true}],error:null};
   return {data:null,error:null};
  }};
}
const service={rpc:async()=>({error:null})};
/** One send in the Conversation as its Turn on the Engine's socket (#1511), played to its end: its events. */
async function played(fake,session,input,key='k1',defaultEffort='medium') {
 if(!fake.settings.sessions.has(session)) fake.settings.sessions.set(session,{profile:main,messages:[]});
 const conversation=`c-${session}`;
 const started=await startConversationTurn(sender(session,defaultEffort),service,{company,person:owner,conversation,agent:lead,message:input,sendKey:key});
 assert.equal(started.state,'started');
 const turn=started.state==='started'?started.run:'';
 const of=()=>turnEvents(conversation,0).filter(event=>event.turn===turn);
 for(const ends=Date.now()+5000;!of().some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
 return of();
}
const makeAsk=`CALL ${madeAgentTool} ${JSON.stringify(asked)}\nREPLY done`;

test('an Owner\'s marked session makes the Agent on the Engine, and gtmworks adds it naming the Owner', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  const events=await played(fake,session,makeAsk);
  // The Turn reports the tool's call as its steps, ending done.
  assert.equal(events.filter(event=>event.kind==='step'&&event.step.tool===madeAgentTool).at(-1)?.step.state,'done');
  assert.equal(fake.settings.agentsMade.length,1);
  const [profile]=fake.settings.agentsMade;
  assert.match(profile,/^ag-[0-9a-f]{32}$/);
  // The profile holds the given instructions as its soul and its About as its description; the Engine lists it with its
  // name, and gtmworks's own list no longer copies the description.
  assert.equal(fake.settings.profiles.get(profile)?.soul,asked.instructions);
  assert.equal(fake.settings.profiles.get(profile)?.description,asked.speciality);
  assert.deepEqual(await on?.plugin.madeAgents(),{state:'found',agents:[{profile,name:'SEO'}]});
  assert.ok(on);
  // Another profile the Engine holds that this session did not make (another Owner's ask, not yet added) is not this
  // Owner's: only the profile this session's own call made is added, naming them.
  fake.settings.profiles.set('ag-b8850000000000000000000000000007',{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{},display_name:'Ads',description:'Runs the ads.'});
  const db=adopting();
  assert.equal((await adoptMadeAgents(db,{company,owner,from:{on,session}})).length,1);
  assert.deepEqual(db.calls,[{name:'adopt_engine_agents',args:{c:company,profiles:[{profile,name:'SEO'}],owner}}]);
  // A session whose calls made nothing asks nothing.
  db.calls.length=0;
  assert.deepEqual(await adoptMadeAgents(db,{company,owner,from:{on,session:`gtmworks-${crypto.randomUUID()}`}}),[]);
  assert.deepEqual(db.calls,[]);
 } finally { await fake.close(); }
});

test('a new Agent made by the main Agent starts at the Company default thinking level, not the main Agent\'s own override', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  // The main Agent has its own override; the Company's default is High (#3986).
  const mainProfile=fake.settings.profiles.get(main);
  mainProfile.config={...mainProfile.config,agent:{...mainProfile.config.agent,reasoning_effort:'low'}};
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  const events=await played(fake,session,makeAsk,'make-effort','high');
  assert.equal(events.filter(event=>event.kind==='step'&&event.step.tool===madeAgentTool).at(-1)?.step.state,'done');
  assert.equal(fake.settings.ownerSessions.get(main)?.get(session)?.effort,'high','the mark carries the Company default');
  const [profile]=fake.settings.agentsMade;
  assert.equal(fake.settings.profiles.get(profile)?.config?.agent?.reasoning_effort,'high','the new profile holds it in its own setting');
  assert.equal(fake.settings.agentsMade.length,1);
  assert.ok(on);
 } finally { await fake.close(); }
});

test('an Engine that cannot be read adds nothing', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const db=adopting();
  assert.deepEqual(await adoptMadeAgents(db,{company}),[]);
  assert.deepEqual(db.calls,[],'no Agent profile listed, nothing asked');
  fake.settings.profilesListStatus=503;
  assert.deepEqual(await adoptMadeAgents(db,{company}),[]);
  assert.deepEqual(db.calls,[]);
 } finally { await fake.close(); }
});

test('a send marks only an active Owner\'s Conversation with the main Agent, and only that Turn makes the Agent', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  // Each Conversation's session, one the Engine holds already, so its Turn runs on that stored id (#1511).
  const sessions=new Map(['c1','c2'].map(conversation=>[`${conversation}-${crypto.randomUUID()}`,`gtmworks-${crypto.randomUUID()}`]));
  for(const session of sessions.values()) fake.settings.sessions.set(session,{profile:main,messages:[]});
  const [c1,c2]=[...sessions.keys()];
  // The reader's database, as start_engine_conversation answers it: c1 is the Owner's with the main Agent, c2 with Faye.
  const reader=conversation=>({
   from:()=>{ const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:conversation===c1?{id:lead}:{},error:null}),then:(done)=>done({data:[{id:lead,name:'Lead',is_default:true},{id:faye,name:'Faye',is_default:false}],error:null})}; return chain; },
   rpc:async(/** @type {string} */ name)=>{
    if(name==='start_engine_conversation') return {data:{state:'engine',agent:conversation===c1?lead:faye,session:sessions.get(conversation),note:null,owner:conversation===c1},error:null};
    if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:main,main:true},{agent:faye,name:'Faye',profile:main,main:false}],error:null};
    return {data:null,error:null};
   }});
  const service={rpc:async()=>({error:null})};
  /** @type {Record<string,string>} */ const states={};
  for(const conversation of [c1,c2]) {
   const started=await startConversationTurn(reader(conversation),service,{company,person:owner,conversation,agent:conversation===c1?lead:faye,
    message:`CALL ${madeAgentTool} ${JSON.stringify(asked)}\nREPLY done`,sendKey:`k-${conversation}`});
   assert.equal(started.state,'started',conversation);
   const turn=started.state==='started'?started.run:'';
   const of=()=>turnEvents(conversation,0).filter(event=>event.turn===turn);
   for(const ends=Date.now()+5000;!of().some(event=>event.kind==='end');) { if(Date.now()>ends) assert.fail('the Turn did not end'); await new Promise(resolve=>setTimeout(resolve,5)); }
   states[conversation]=String(of().filter(event=>event.kind==='step').at(-1)?.step.state);
  }
  const marked=fake.settings.ownerSessions.get(main);
  assert.deepEqual([...(marked?.keys()??[])],[sessions.get(c1)],'only the Owner\'s Conversation with the main Agent is marked');
  assert.equal(marked?.get(String(sessions.get(c1)))?.person,owner);
  // Both Turns call the tool (Faye runs on the same profile here): the marked one makes the Agent in its own turn, which
  // the mark was there for, and the other is refused.
  assert.deepEqual(states,{[c1]:'done',[c2]:'failed'});
  assert.equal(fake.settings.agentsMade.length,1);
 } finally { await fake.close(); }
});

test('the slow check adds what was missed, naming no one, every five minutes, and never reads an Engine two Companies share', async () => {
 const fake=await engineServing(company);
 const other='10000000-0000-0000-0000-000000000886';
 try {
  await withPlugin(fake);
  fake.settings.profiles.set('ag-b8850000000000000000000000000002',{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{},display_name:'Ads',description:'Runs the ads.'});
  // A profile gtmworks made itself has no name shown, and is not one the main Agent made.
  fake.settings.profiles.set('ag-b8850000000000000000000000000003',{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{},display_name:null,description:''});
  const db=adopting(); const rows=[{company_id:company,profile:main}];
  const worker={from:noAgents,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>name==='engine_tools_due'?{data:rows,error:null}:db.rpc(name,args)};
  let at=1_800_000_000_000; const memory={drift:0}; const now=()=>at;
  // A profile first seen listed waits one pass, so a make act kept after this pass's acts read names who asked first.
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0});
  assert.deepEqual(db.calls,[]);
  at+=300000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:1,acts:0});
  assert.deepEqual(db.calls.map(call=>call.args),[{c:company,profiles:[{profile:'ag-b8850000000000000000000000000002',name:'Ads'}],owner:null}]);
  at+=60000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0},'not again within five minutes');
  // A second Company on the same Engine: neither is read.
  engineRecord(other,fake); rows.push({company_id:other,profile:companyProfile(other)});
  at+=300000; db.calls.length=0;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0});
  assert.deepEqual(db.calls,[]);
 } finally { engineRecord(other,null); await fake.close(); }
});

test('in a Company whose only model access is an API key, the Agent the plugin makes is given the Company\'s keys and answers its first message (#992)', async () => {
 const fake=await engineServing(company);
 const space=`cs-${main.slice(3)}`;
 const known='sk-or-v1-known-0123456789abcdef0123456789abcdef';
 const tool='fal-test-key-0123456789abcdef';
 try {
  await withPlugin(fake);
  // The shared space holds a Provider's API key and a tool's key, set before the Agent is made; no subscription is signed in.
  fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{},env:{OPENROUTER_API_KEY:known,FAL_KEY:tool}});
  Object.assign(fake.settings.profiles.get(main),{provider:'openrouter',model:'openai/gpt-5.5'});
  fake.settings.profiles.get(main).env={...fake.settings.profiles.get(main).env,OPENROUTER_API_KEY:known,FAL_KEY:tool};
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  const events=await played(fake,session,makeAsk,'make-keys');
  const [profile]=fake.settings.agentsMade;
  assert.ok(profile);
  assert.equal(fake.settings.profiles.get(profile)?.env?.OPENROUTER_API_KEY,undefined,'the plugin gives the new profile none of the Company\'s keys');
  // The database as adopt_engine_agents, agent_key_wait_work and release_agent_key_wait answer it: the Company holds a
  // key, so the Agent it adds waits for the keys, and the worker's key-giving pass lists it.
  const agent=agentOf(profile);
  const waits=new Set(); const calls=/** @type {any[]} */([]);
  const db={rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ calls.push({name,args});
   if(name==='adopt_engine_agents') { for(const one of args.profiles) waits.add(one.profile); return {data:[agent],error:null}; }
   if(name==='agent_key_wait_work') return {data:[...waits].map(waiting=>({company_id:company,agent_id:agent,profile:waiting,space,keeper:main,seen:1})),error:null};
   // The Company holds a key, so no wait is a removed key's clean-up (#1152).
   if(name==='agent_key_clean_work') return {data:[],error:null};
   if(name==='release_agent_key_wait') return {data:waits.delete(args.engine_profile),error:null};
   return {data:null,error:{message:'unexpected'}}; }};
  assert.deepEqual(await adoptMadeAgents(db,{company,owner,from:{on,session}}),[agent]);
  assert.deepEqual(await releaseKeyWaits(db),{released:1});
  assert.equal(waits.size,0,'its wait ends once the keys are given');
  const given=fake.settings.profiles.get(profile);
  assert.equal(given?.env?.OPENROUTER_API_KEY,known,'its profile holds the Company\'s Provider key');
  assert.equal(given?.env?.FAL_KEY,tool,'and the tool\'s key set before it was made');
  assert.deepEqual([given?.provider,given?.model],['openrouter','openai/gpt-5.5'],'on the main Agent\'s model');
  // Its first message is answered on its own profile.
  const engine=hermesEngine({...install(fake),profile});
  const first=await startSessionRun({...install(fake),profile,session:'conversation-992',input:'Write the June article',idempotencyKey:'send-992'});
  let read=await engine.read(/** @type {string} */(first));
  for(const ends=Date.now()+5000;read.state==='running';) { if(Date.now()>ends) assert.fail('the Agent did not answer'); await new Promise(resolve=>setTimeout(resolve,10)); read=await engine.read(/** @type {string} */(first)); }
  assert.equal(read.state,'completed');
  const said=JSON.stringify([calls,events]);
  for(const secret of [known,tool]) assert.ok(!said.includes(secret),'no key reaches the database or the Conversation');
 } finally { await fake.close(); }
});

// #1353: the make tool keeps an act naming the Administrator whose ask it was. The acts reader, which may run before the
// session holds the tool's answer, adds the Agent from it naming them; the slow check reads the acts before the Engine's
// list, so an Agent made while nobody had the Conversation open is added naming its requester too.
/** The database as adopt_engine_agents answers it: each profile is added once, by whichever call comes first. */
function adoptingOnce() {
 const calls=/** @type {any[]} */([]); const held=new Set();
 return {calls,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ calls.push({name,args});
  if(name!=='adopt_engine_agents') return {data:null,error:null};
  const fresh=args.profiles.filter(one=>!held.has(one.profile)); for(const one of fresh) held.add(one.profile);
  return {data:fresh.map(one=>agentOf(one.profile)),error:null}; }};
}

test('the Agent an Administrator asked for is added naming them, by the acts read as by the session read (#1353)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  await played(fake,session,makeAsk,'make-1353');
  const [profile]=fake.settings.agentsMade;
  assert.ok(on&&profile);
  // The acts read comes first: it adds the Agent naming the Administrator, and says so for the page.
  const db=adoptingOnce();
  const acts=await adoptAgentActs(db,{company,from:{on,session}});
  assert.deepEqual(acts.added,[agentOf(profile)]);
  assert.deepEqual(db.calls.map(call=>call.args.owner),[owner],'never as one nobody asked for');
  // The session read after it finds nothing left to add.
  assert.deepEqual(await adoptMadeAgents(db,{company,owner,from:{on,session}}),[]);
 } finally { await fake.close(); }
});

test('the slow check adds an Agent made while nobody had the Conversation open naming the Administrator who asked (#1353)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  await played(fake,session,makeAsk,'make-1353-slow');
  const db=adoptingOnce(); const rows=[{company_id:company,profile:main}];
  const worker={from:noAgents,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>name==='engine_tools_due'?{data:rows,error:null}:db.rpc(name,args)};
  assert.deepEqual(await keepMadeAgents(worker,{memory:{drift:0,acts:new Map()},now:()=>1_800_000_000_000}),{added:1,acts:0});
  assert.deepEqual(db.calls.filter(call=>call.name==='adopt_engine_agents').map(call=>call.args.owner),[owner],
   'the act names the Administrator; the Engine\'s list adds nothing naming no one');
 } finally { await fake.close(); }
});

test('the slow check leaves the Engine\'s list for the next pass while its acts read stopped early (#1353 review)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  await played(fake,session,makeAsk,'make-1353-early');
  const db=adoptingOnce(); const rows=[{company_id:company,profile:main}];
  // The database answers the first adoption with an error: the make act stays unread, so nothing is added naming no one.
  let failing=true;
  const worker={from:noAgents,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
   if(name==='engine_tools_due') return {data:rows,error:null};
   if(name==='adopt_engine_agents'&&failing) { failing=false; db.calls.push({name,args}); return {data:null,error:{message:'busy'}}; }
   return db.rpc(name,args); }};
  const memory={drift:0,acts:new Map()}; let at=1_800_000_000_000; const now=()=>at;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0});
  assert.deepEqual(db.calls.map(call=>call.args.owner),[owner],'the list is not read to add it naming no one');
  at+=300000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:1,acts:0});
  assert.deepEqual(db.calls.filter(call=>call.name==='adopt_engine_agents').map(call=>call.args.owner),[owner,owner,null],'the next pass adds it naming the Administrator; the Engine\'s list then has nothing left to add');
 } finally { await fake.close(); }
});

test('the slow check never adds naming no one an Agent made after its acts read (#1353 review)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  await played(fake,session,makeAsk,'make-1353-between');
  // As if the Agent was made while the pass ran, after its acts read: the Engine lists it, the acts read sees no act.
  const kept=fake.settings.settingActs.splice(0);
  const db=adoptingOnce(); const rows=[{company_id:company,profile:main}];
  const worker={from:noAgents,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>name==='engine_tools_due'?{data:rows,error:null}:db.rpc(name,args)};
  const memory={drift:0,acts:new Map(),listed:new Map()}; let at=1_800_000_000_000; const now=()=>at;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0},'listed for the first time: it waits');
  assert.deepEqual(db.calls,[]);
  fake.settings.settingActs.push(...kept);
  at+=300000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:1,acts:0});
  assert.deepEqual(db.calls.filter(call=>call.name==='adopt_engine_agents').map(call=>call.args.owner),[owner,null],'its make act names the Administrator first; the Engine\'s list then has nothing left to add');
 } finally { await fake.close(); }
});

test('a make act the slow check cannot write holds back only its own Agent, never one with no make act (#1353 review)', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  await played(fake,session,makeAsk,'make-1353-stuck');
  const [seo]=fake.settings.agentsMade;
  // An Agent the Engine lists with no make act, as one made before the make tool kept its own.
  const ads='ag-b8850000000000000000000000000002';
  fake.settings.profiles.set(ads,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{},display_name:'Ads',description:'Runs the ads.'});
  // The database does not answer the make act's adoption, pass after pass: the acts read stops at it.
  const db=adoptingOnce(); const rows=[{company_id:company,profile:main}];
  const worker={from:noAgents,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{
   if(name==='engine_tools_due') return {data:rows,error:null};
   if(name==='adopt_engine_agents'&&args.owner!==null) { db.calls.push({name,args}); return {data:null,error:{message:'busy'}}; }
   return db.rpc(name,args); }};
  const memory={drift:0,acts:new Map(),listed:new Map()}; let at=1_800_000_000_000; const now=()=>at;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0,acts:0},'first seen listed: both wait a pass');
  at+=300000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:1,acts:0});
  const ownerless=db.calls.filter(call=>call.name==='adopt_engine_agents'&&call.args.owner===null).flatMap(call=>call.args.profiles.map(one=>one.profile));
  assert.deepEqual(ownerless,[ads],'the Agent with no make act is added; the one whose make act is unread is not added naming no one');
  assert.ok(!ownerless.includes(seo));
 } finally { await fake.close(); }
});
