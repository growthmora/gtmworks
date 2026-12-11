import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { inReadScope } from '../lib/engine/handle.mjs';
import { listenerHealth } from '../lib/engine/transport.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { readCompanySignIns } from '../lib/company-sign-in.mjs';
import { readCompanyKeys } from '../lib/provider-keys.mjs';
import { readProviderModels } from '../lib/provider-models.mjs';
import { readCompanyModels } from '../lib/engine-settings.mjs';
import { readCompanySpeech } from '../lib/company-speech.mjs';
import { readCompanyApps } from '../lib/company-apps.mjs';
import { readCompanyLearning } from '../lib/company-learning.mjs';
import { readCompanyRoutines } from '../lib/agent-routines.mjs';

// #2478: a Settings part of a Company of 20 Agents is one call to the Engine, whatever the number of Agents. Each part is
// read twice over the Hermes wire fake: call by call as before (the ground truth), and inside a read scope, where the part
// asks gtmworks's plugin for every Engine read route it needs at once. The answers are equal; the second read makes one
// call (two where a sign-in is held only on some profiles, and the part cannot know it before the root answers), and no
// other call to the Engine; and the first made one per profile and route.
const company='10000000-0000-0000-0000-000000000001';
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const main=companyProfile(company);
const agentId=at=>`3a000000-0000-0000-0000-${String(at).padStart(12,'0')}`;
const profileOf=at=>`ag-${hex(agentId(at))}`;
const AGENTS=20;
const people=Array.from({length:AGENTS-1},(_,at)=>({agent:agentId(at+1),name:`Agent ${at+1}`,profile:profileOf(at+1)}));

const seed=fake=>{
 fake.settings.bundledPlugin=true;
 // Profiles differ in what they hold, so an answer given to the wrong profile is not equal to the one asked alone.
 const efforts=['high','medium','low'];
 for(const [at,name] of [space,main,...people.map(row=>row.profile)].entries()) fake.settings.profiles.set(name,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{agent:{reasoning_effort:efforts[at%efforts.length]}},credentials:{},
  env:{ANTHROPIC_API_KEY:'sk-ant-test-0123456789abcdef',OPENROUTER_API_KEY:'sk-or-v1-test-0123456789abcdef'}});
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
};
// The person's own session, as the database answers an Owner who sees every Agent.
function database() {
 const rows=[{agent:'a1',name:'Lead',profile:main},...people];
 const db={
  rpc:async(name)=>{
   if(name==='is_company_owner') return {data:true,error:null};
   if(name==='company_engine_target') return {data:[{profile:main,profiles:[main,...people.map(row=>row.profile)]}],error:null};
   if(name==='company_key_profiles') return {data:[{profile:space,kind:'space',agent:null,name:null},{profile:main,kind:'company',agent:'a1',name:'Lead'},
    ...people.map(row=>({profile:row.profile,kind:'agent',agent:row.agent,name:row.name}))],error:null};
   if(name==='company_agent_models') return {data:rows.map(row=>({agent:row.agent,name:row.name,profile:row.profile,own:true,choosable:true})),error:null};
   if(name==='company_app_agents') return {data:rows.map((row,at)=>({agent:row.agent,name:row.name,connection:'f0000000-0000-0000-0000-000000000011',profile:row.profile,main:at===0,own:true})),error:null};
   if(name==='company_key_unfinished_profiles') return {data:[],error:null};
   return {data:null,error:{message:`unexpected ${name}`}};
  },
  from:table=>({select:()=>({eq:async()=>table==='provider_order'?{data:[],error:null}:{data:null,error:{message:'unexpected'}}})}),
 };
 return db;
}
const service={rpc:async()=>({data:null,error:null})};

// Each part with how it is read for the Company; the answers are compared whole.
const parts={
 signIns:db=>readCompanySignIns(db,{company}),
 keys:db=>readCompanyKeys(db,service,{company}),
 providers:db=>readProviderModels(db,{company}),
 models:db=>readCompanyModels(db,{company,owner:true}),
 speech:db=>readCompanySpeech(db,{company}),
 apps:db=>readCompanyApps(db,{company,test:false}),
 learning:db=>readCompanyLearning(db,{company}),
 routines:db=>readCompanyRoutines(db,{company}),
};
// The management calls the Engine took apart from the batch's own, and the batches.
const engineCalls=fake=>fake.settings.managed.filter(call=>!(call.method==='POST'&&call.path?.startsWith('/api/plugins/gtmworks/reads')));

for(const [name,read] of Object.entries(parts)) {
 test(`the ${name} part of a Company of ${AGENTS} Agents is one call to the Engine, and reads what the calls one by one read`,async()=>{
  const fake=await engineServing(company);
  try {
   seed(fake);
   const db=database();
   const before=fake.settings.managed.length;
   const alone=await read(db);
   const aloneCalls=engineCalls(fake).length-before;
   assert.ok(aloneCalls>=AGENTS,`read call by call it takes a call for each of the Agents (${aloneCalls})`);
   fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0;
   const together=await inReadScope(()=>read(db));
   assert.deepEqual(together,alone,'the same answer');
   assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batch');
   assert.equal(fake.settings.batches.length,1,`${fake.settings.batches.length} batch calls`);
   assert.ok(fake.settings.batchedReads.length>=AGENTS-1,'the Engine answered each profile\'s routes inside the one call');
  } finally { await fake.close(); }
 });
}

// The Models section reads five parts together, and several want the same routes (each profile's model list, the sign-ins,
// the variables): a route one part is asking is waited for by the others, never asked twice.
test(`the parts of Models read together ask the Engine for each route once, and read what they read apart`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database();
  const names=['signIns','models','keys','providers','speech'];
  const alone=await Promise.all(names.map(name=>parts[name](db)));
  fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0;
  const together=await Promise.all(names.map(name=>inReadScope(()=>parts[name](db))));
  assert.deepEqual(together,alone,'the same answers');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batches');
  const asked=fake.settings.batches.flat();
  assert.equal(asked.length,new Set(asked).size,'no route asked twice');
 } finally { await fake.close(); }
});

// #2499: the Models page checks each profile's model list against the models its provider serves the profile's key
// (lib/served-models.mjs), which asked the Engine for the profile's key and address, two calls each, however many profiles
// shared the key. In a read scope they are asked of the plugin with the model lists, so the Engine is asked a number of
// times that does not grow with the profiles, and the provider's own list is read once for a key they share.
async function fakeOpenCode(served) {
 const { createServer }=await import('node:http');
 /** @type {string[]} */
 const asked=[];
 const server=createServer((request,response)=>{
  asked.push(request.headers.authorization??'');
  response.writeHead(200,{'Content-Type':'application/json'});
  response.end(JSON.stringify({object:'list',data:served.map(id=>({id,object:'model'}))}));
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 return {base:`http://127.0.0.1:${server.address().port}/zen/go/v1`,asked,close:()=>new Promise(done=>server.close(done))};
}
test(`the Models page of a Company of ${AGENTS} Agents sharing an OpenCode Go key asks the Engine for the key once for all, the provider once, and offers the same models`,async()=>{
 const fake=await engineServing(company); const go=await fakeOpenCode(['glm-5.3','gemini-4-argon']);
 try {
  seed(fake);
  fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
  fake.settings.providerModels['opencode-go']=['mimo-v2-omni','glm-5.3','kimi-k2.5','gemini-4-argon'];
  const holdKey=key=>{ for(const name of [space,main,...people.map(row=>row.profile)]) Object.assign(fake.settings.profiles.get(name).env,{OPENCODE_GO_API_KEY:key,OPENCODE_GO_BASE_URL:go.base}); };
  const db=database();
  // The provider's list is kept per key, so each read has a key of its own to be a cold read.
  holdKey('sk-go-test-call-by-call-0123456789');
  fake.settings.reveals.length=0; fake.settings.managed.length=0;
  const alone=await readCompanyModels(db,{company,owner:true});
  const aloneReveals=fake.settings.managed.filter(call=>call.path==='/api/env/reveal').length;
  assert.equal(aloneReveals,2*(AGENTS+1),'call by call, the Engine is asked for the key and the address of each profile and of the shared space');
  assert.equal(go.asked.length,1,'a key the profiles share is one read of the provider');
  assert.ok(alone.models.agents.every(agent=>agent.options.some(option=>option.served)),'the models are marked as the provider serves them');
  holdKey('sk-go-test-in-one-call-0123456789');
  go.asked.length=0; fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.reveals.length=0;
  const together=await inReadScope(()=>readCompanyModels(db,{company,owner:true}));
  assert.deepEqual(together,alone,'the same models');
  assert.deepEqual(fake.settings.managed.filter(call=>call.path?.startsWith('/api/env/reveal')),[],'no call to the Engine for a key or an address');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batch');
  assert.equal(fake.settings.batches.length,1);
  assert.equal(fake.settings.batches[0].filter(path=>path.startsWith('/api/env/reveal')).length,2*(AGENTS+1),'the keys and addresses of every profile asked in that one call');
  assert.equal(go.asked.length,1,'the provider is read once for the key all of them share');
  assert.deepEqual(go.asked,['Bearer sk-go-test-in-one-call-0123456789'],'with the key the Engine holds');
  // Within the five minutes the provider is not asked again, and the Engine is still asked once for all the keys.
  go.asked.length=0; fake.settings.batches.length=0;
  assert.deepEqual(await inReadScope(()=>readCompanyModels(db,{company,owner:true})),alone,'the same models again');
  assert.equal(go.asked.length,0,'kept: the provider is not read again');
  assert.equal(fake.settings.batches.length,1,'one call to the Engine');
  const lists=together.models.agents.map(agent=>agent.options.filter(option=>option.provider==='opencode-go').map(option=>option.model));
  assert.deepEqual(lists[0],['glm-5.3','gemini-4-argon'],'what the provider does not serve is not offered');
 } finally { await go.close(); await fake.close(); }
});

// #2521: one route of the batch that never answers is the plugin's 504 for that route alone, inside the web side's deadline:
// the other 19 answers are kept and used, and the listener is not marked slow by the batch call.
test(`one stalled route of a batch of ${AGENTS} Agents' Routines is a 504 beside the others, which are used without a second read`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database();
  const alone=await parts.routines(db);
  const stalled=people[3].profile;
  fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0;
  fake.settings.batchedStall=path=>path.includes(`profile=${stalled}`);
  const together=await inReadScope(()=>parts.routines(db));
  assert.deepEqual(together,alone,'the part reads what it read apart, the stalled Agent\'s Routines included');
  assert.equal(fake.settings.batches.length,1,'one batch call: the healthy answers were not dropped and asked again');
  assert.deepEqual(engineCalls(fake).map(call=>call.path),[`/api/cron/jobs?profile=${stalled}`],'only the stalled route is read again, as an ordinary call; the other 19 answers are used');
  assert.equal(listenerHealth({address:fake.address,managementAddress:fake.managementAddress},'management').state,'answering','the listener is not marked slow');
 } finally { await fake.close(); }
});
