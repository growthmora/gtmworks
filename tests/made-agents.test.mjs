import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, engineRecord } from './engine-records.mjs';
import { companyProfile, toolConfig } from '../lib/agent-toolsets.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { keepMainAgentPlugins } from '../lib/main-agent-plugin.mjs';
import { adoptMadeAgents, keepMadeAgents, madeAgentTool } from '../lib/made-agents.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { readRunEvents, startSessionRun } from '../lib/engine/runs.mjs';
import { liveLines } from '../lib/live-steps.mjs';
import { startConversationRun } from '../lib/conversation-start.mjs';

// #885 against the Hermes wire fake: an Owner's Conversation with the main Agent is marked as an Owner's for the main
// Agent's plugin before its Run starts, the Run calls the plugin's tool, which makes the Agent's profile in the Engine, and
// gtmworks reads the Engine's profiles and asks the database to add the one it lacks, naming the Owner; the slow check
// adds one that was missed, naming no one. Another Agent's Conversation is never marked.
const company='10000000-0000-0000-0000-000000000885';
const main=companyProfile(company);
const owner='20000000-0000-0000-0000-000000000001';
const lead='a8850000-0000-0000-0000-000000000001';
const faye='a8850000-0000-0000-0000-000000000002';
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const asked={name:'SEO',speciality:'Writes the blog for search.',instructions:'You write the blog for search.'};
/** A main Agent's profile with the plugin loaded, as the worker leaves it. */
async function withPlugin(fake) {
 const config=toolConfig({profile:main});
 assert.equal((await provideProfile(install(fake),{name:main,soul:'',config,forbidden:config.agent.disabled_toolsets})).state,'configured');
 const due={rpc:async name=>name==='engine_tools_due'?{data:[{company_id:company,profile:main,subagents:false}],error:null}:{data:null,error:null}};
 await keepMainAgentPlugins(due,{});
 fake.settings.agentAsks=input=>input.startsWith('Make')?asked:null;
}
/** The database the adoption asks: it records each call and answers the profiles' ids, as adopt_engine_agents does. */
function adopting() {
 const calls=/** @type {any[]} */([]);
 return {calls,rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ calls.push({name,args});
  return {data:name==='adopt_engine_agents'?args.profiles.map(one=>`${one.profile.slice(3,11)}-${one.profile.slice(11,15)}-${one.profile.slice(15,19)}-${one.profile.slice(19,23)}-${one.profile.slice(23)}`):null,error:null}; }};
}
/** Plays one Run to its end, as the live read follows it. */
async function played(fake,run) {
 const lines=[]; for await(const line of liveLines(run,readRunEvents({...install(fake),profile:main,run}),{reply:true})) lines.push(line);
 return lines;
}

test('an Owner\'s marked session makes the Agent on the Engine, and gtmworks adds it naming the Owner', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const on=(await companyEngine(company))?.on(main);
  const session=`gtmworks-${crypto.randomUUID()}`;
  assert.equal((await on?.plugin.markOwner({session,person:owner}))?.state,'marked');
  const run=/** @type {string} */(await startSessionRun({...install(fake),profile:main,session,input:'Make me an SEO agent',idempotencyKey:'make-1'}));
  const lines=await played(fake,run);
  // The Run reports the tool's call as a step, done.
  assert.deepEqual(lines.filter(line=>'steps' in line).at(-1)?.steps,[{tool:madeAgentTool,preview:'SEO',state:'done'}]);
  assert.equal(fake.settings.agentsMade.length,1);
  const [profile]=fake.settings.agentsMade;
  assert.match(profile,/^ag-[0-9a-f]{32}$/);
  // The profile holds the given instructions as its soul, and the Engine lists it with its name and speciality.
  assert.equal(fake.settings.profiles.get(profile)?.soul,asked.instructions);
  assert.deepEqual(await on?.plugin.madeAgents(),{state:'found',agents:[{profile,name:'SEO',speciality:'Writes the blog for search.'}]});
  assert.ok(on);
  // Another profile the Engine holds that this session did not make (another Owner's ask, not yet added) is not this
  // Owner's: only the profile this session's own call made is added, naming them.
  fake.settings.profiles.set('ag-b8850000000000000000000000000007',{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{},display_name:'Ads',description:'Runs the ads.'});
  const db=adopting();
  assert.equal((await adoptMadeAgents(db,{company,owner,from:{on,session}})).length,1);
  assert.deepEqual(db.calls,[{name:'adopt_engine_agents',args:{c:company,profiles:[{profile,name:'SEO',speciality:'Writes the blog for search.'}],owner}}]);
  // A session whose calls made nothing asks nothing.
  db.calls.length=0;
  assert.deepEqual(await adoptMadeAgents(db,{company,owner,from:{on,session:`gtmworks-${crypto.randomUUID()}`}}),[]);
  assert.deepEqual(db.calls,[]);
 } finally { await fake.close(); }
});

test('an unmarked session is refused by the tool and makes nothing, and an Engine that cannot be read adds nothing', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const run=/** @type {string} */(await startSessionRun({...install(fake),profile:main,session:`gtmworks-${crypto.randomUUID()}`,input:'Make me an SEO agent',idempotencyKey:'make-2'}));
  const lines=await played(fake,run);
  assert.deepEqual(lines.filter(line=>'steps' in line).at(-1)?.steps,[{tool:madeAgentTool,preview:'SEO',state:'failed'}]);
  assert.deepEqual(fake.settings.agentsMade,[]);
  const db=adopting();
  assert.deepEqual(await adoptMadeAgents(db,{company}),[]);
  assert.deepEqual(db.calls,[],'no Agent profile listed, nothing asked');
  fake.settings.profilesListStatus=503;
  assert.deepEqual(await adoptMadeAgents(db,{company}),[]);
  assert.deepEqual(db.calls,[]);
 } finally { await fake.close(); }
});

test('a send marks only an active Owner\'s Conversation with the main Agent, and only that Run makes the Agent', async () => {
 const fake=await engineServing(company);
 try {
  await withPlugin(fake);
  const sessions=new Map([['c1',`gtmworks-${crypto.randomUUID()}`],['c2',`gtmworks-${crypto.randomUUID()}`]]);
  // The reader's database, as start_engine_conversation answers it: c1 is the Owner's with the main Agent, c2 with Faye.
  const reader=conversation=>({
   from:()=>{ const chain={select:()=>chain,eq:()=>chain,maybeSingle:async()=>({data:conversation==='c1'?{id:lead}:{open_runs:[]},error:null}),then:(done)=>done({data:[{id:lead,name:'Lead',is_default:true},{id:faye,name:'Faye',is_default:false}],error:null})}; return chain; },
   rpc:async(/** @type {string} */ name)=>{
    if(name==='start_engine_conversation') return {data:{state:'engine',agent:conversation==='c1'?lead:faye,session:sessions.get(conversation),note:null,owner:conversation==='c1'},error:null};
    if(name==='company_app_agents') return {data:[{agent:lead,name:'Lead',profile:main,main:true},{agent:faye,name:'Faye',profile:main,main:false}],error:null};
    return {data:null,error:null};
   }});
  const service={rpc:async()=>({error:null})};
  /** @type {Record<string,string>} */ const runs={};
  for(const conversation of ['c1','c2']) {
   const started=await startConversationRun(reader(conversation),service,{company,person:owner,conversation,agent:conversation==='c1'?lead:faye,message:'Make me an SEO agent',sendKey:`k-${conversation}`});
   assert.equal(started.state,'started',conversation);
   runs[conversation]=String(started.state==='started'&&started.run);
  }
  const marked=fake.settings.ownerSessions.get(main);
  assert.deepEqual([...(marked?.keys()??[])],[sessions.get('c1')],'only the Owner\'s Conversation with the main Agent is marked');
  assert.equal(marked?.get(String(sessions.get('c1')))?.person,owner);
  // Both Runs ask the tool (Faye runs on the same profile here): the marked one makes the Agent in its own turn, which
  // the mark was there for, and the other is refused.
  assert.deepEqual((await played(fake,runs.c1)).filter(line=>'steps' in line).at(-1)?.steps,[{tool:madeAgentTool,preview:'SEO',state:'done'}]);
  assert.deepEqual((await played(fake,runs.c2)).filter(line=>'steps' in line).at(-1)?.steps,[{tool:madeAgentTool,preview:'SEO',state:'failed'}]);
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
  const db=adopting(); const rows=[{company_id:company,profile:main,subagents:false}];
  const worker={rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>name==='engine_tools_due'?{data:rows,error:null}:db.rpc(name,args)};
  let at=1_800_000_000_000; const memory={drift:0}; const now=()=>at;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:1});
  assert.deepEqual(db.calls.map(call=>call.args),[{c:company,profiles:[{profile:'ag-b8850000000000000000000000000002',name:'Ads',speciality:'Runs the ads.'}],owner:null}]);
  at+=60000;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0},'not again within five minutes');
  // A second Company on the same Engine: neither is read.
  engineRecord(other,fake); rows.push({company_id:other,profile:companyProfile(other),subagents:false});
  at+=300000; db.calls.length=0;
  assert.deepEqual(await keepMadeAgents(worker,{memory,now}),{added:0});
  assert.deepEqual(db.calls,[]);
 } finally { engineRecord(other,null); await fake.close(); }
});
