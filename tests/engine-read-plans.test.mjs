import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { isEngineReadBatch } from './fake-hermes.mjs';
import { companyEngine, inReadScope, readStats } from '../lib/engine/handle.mjs';
import { dropEngine, forgetKept, measuredRead } from '../lib/settings-part-kept.mjs';
import { listenerHealth } from '../lib/engine/transport.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { readCompanyKeysOut, readCompanySignIns } from '../lib/company-sign-in.mjs';
import { readCompanyKeys } from '../lib/provider-keys.mjs';
import { readModelAccess, readProviderModels } from '../lib/provider-models.mjs';
import { readCompanyModels } from '../lib/engine-settings.mjs';
import { readCompanyImages } from '../lib/image-provider.mjs';
import { readCompanySpeech } from '../lib/company-speech.mjs';
import { readAgentUsage, readCompaniesUsage, readCompanyApps } from '../lib/company-apps.mjs';
import { readCompanyWebSearch } from '../lib/web-search.mjs';
import { readCompanyRoutineWeek } from '../lib/agent-routines.mjs';
import { createRoutine } from '../lib/engine/routines.mjs';
import { readCompanyMoa } from '../lib/moa-preset.mjs';
import { readCompanyVideo } from '../lib/video-provider.mjs';
import { readToolKeys } from '../lib/tool-keys.mjs';
import { readCompanyLearning } from '../lib/company-learning.mjs';
import { readCompanyRoutines } from '../lib/agent-routines.mjs';

// #2478: a Settings part of a Company of 20 Agents is one call to the Engine, whatever the number of Agents. Each part is
// read twice over the Hermes wire fake: call by call as before (the ground truth), and inside a read scope, where the part
// asks gtmworks's plugin for every Engine read route it needs at once. The answers are equal; the second read makes one
// call, the profiles' own sign-ins asked beside the root's whether or not the root holds every provider (#3274, ADR 0065),
// and no other call to the Engine; and the first made one per profile and route.
const company='10000000-0000-0000-0000-000000000001';
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const main=companyProfile(company);
const agentId=at=>`3a000000-0000-0000-0000-${String(at).padStart(12,'0')}`;
const profileOf=at=>`ag-${hex(agentId(at))}`;
const AGENTS=20;
const people=Array.from({length:AGENTS-1},(_,at)=>({agent:agentId(at+1),name:`Agent ${at+1}`,profile:profileOf(at+1)}));

const seed=fake=>{
 // Profiles differ in what they hold, so an answer given to the wrong profile is not equal to the one asked alone.
 const efforts=['high','medium','low'];
 for(const [at,name] of [space,main,...people.map(row=>row.profile)].entries()) fake.settings.profiles.set(name,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{agent:{reasoning_effort:efforts[at%efforts.length]}},credentials:{},
  env:{ANTHROPIC_API_KEY:'sk-ant-test-0123456789abcdef',OPENROUTER_API_KEY:'sk-or-v1-test-0123456789abcdef'}});
 // Both sign-ins on the root, as the install keeps them (#384): each profile's own is still asked in the same call, unused (#3274).
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 fake.settings.defaultCredentials['openai-codex']='root-codex-token';
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
 // Work of the period on two of them, one session older than it.
 for(const [at,days] of [[1,2],[2,3],[2,60]]) fake.settings.sessions.set(`s-${at}-${days}`,{profile:people[at].profile,source:'cron',model:'claude-opus-4-6',started_at:Math.floor(Date.now()/1000)-days*86400,input_tokens:100*days,output_tokens:10,messages:[]});
};
// The person's own session, as the database answers an Owner who sees every Agent.
function database() {
 const rows=[{agent:'a1',name:'Lead',profile:main},...people];
 const db={
  rpc:async(name)=>{
   if(name==='is_company_owner'||name==='can_manage_company') return {data:true,error:null};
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
 // As the route reads it, with the shared space's key quota (#2702).
 signIns:db=>readCompanySignIns(db,{company,keysOut:true}),
 // The quota read again on its own (#2997), with every Agent's model list for a model cooled without a pool mark (#3433).
 keysOut:db=>readCompanyKeysOut(db,{company}),
 keys:db=>readCompanyKeys(db,service,{company}),
 providers:db=>readProviderModels(db,{company}),
 models:db=>readCompanyModels(db,{company,owner:true}),
 // What the Agents make images with, apart from the models, which waited for it (#4510).
 images:db=>readCompanyImages(db,{company}),
 speech:db=>readCompanySpeech(db,{company}),
 apps:db=>readCompanyApps(db,{company,test:false}),
 learning:db=>readCompanyLearning(db,{company}),
 routines:db=>readCompanyRoutines(db,{company}),
 // Usage asked the Engine three to twenty-two times a profile, 72 calls for 11 of them.
 usage:db=>readCompaniesUsage(db,{companies:[company],days:30}),
};
// The management calls the Engine took apart from the batch's own, and the batches.
const engineCalls=fake=>fake.settings.managed.filter(call=>!isEngineReadBatch(call));

for(const [name,read] of Object.entries(parts)) {
 test(`the ${name} part of a Company of ${AGENTS} Agents is one call to the Engine, and reads what the calls one by one read`,async()=>{
  const fake=await engineServing(company);
  try {
   seed(fake);
   const db=database();
   const before=fake.settings.managed.length;
   const alone=await read(db);
   const aloneCalls=engineCalls(fake).length-before;
   // The sign-ins, and the Providers' reads made of them, read no profile's own call by call while the root holds both: their
   // fan-out is the tests below.
   const fansOut=!['signIns','providers'].includes(name);
   if(fansOut) assert.ok(aloneCalls>=AGENTS,`read call by call it takes a call for each of the Agents (${aloneCalls})`);
   fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0;
   const together=await inReadScope(()=>read(db));
   assert.deepEqual(together,alone,'the same answer');
   assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batch');
   assert.equal(fake.settings.batches.length,1,`${fake.settings.batches.length} batch calls`);
   if(fansOut) assert.ok(fake.settings.batchedReads.length>=AGENTS-1,'the Engine answered each profile\'s routes inside the one call');
   // #3433: the quota asks what every Agent's accounts can do now, inside that same one call, and no Agent's whole model
   // list, which is 40 to 70 ms of the Engine's one process each: none of them is out here.
   if(['signIns','keysOut'].includes(name)) {
    assert.deepEqual(fake.settings.batches[0].filter(path=>path.includes('/account-states')).sort(),
     [main,...people.map(row=>row.profile),...name==='signIns'?['default']:[]].map(profile=>`/api/plugins/gtmworks/account-states?profile=${profile}`).sort(),'every Agent\'s accounts, and for the sign-ins the root\'s (#4488)');
    assert.deepEqual(fake.settings.batches[0].filter(path=>path.startsWith('/api/model/options')),[],'no Agent\'s list');
   }
  } finally { await fake.close(); }
 });
}

// #4510: the reset of a key that is out, and of a model that is cooled, is on the Agent's own model list: those Agents' lists alone
// are asked, in one more call however many they are.
test(`the quota of ${AGENTS} Agents asks the model lists of the ones the Engine holds back, and no other`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database(); const reset=new Date(Date.now()+3600e3).toISOString(); const [out,cooled]=[people[2],people[5]];
  const key=last_status=>({openrouter:[{id:'key1',label:'key1',auth_type:'api_key',source:'env:OPENROUTER_API_KEY',priority:0,access_token:'sk-test-0123456789',last_status}]});
  fake.settings.profilePools.set(out.profile,key('exhausted')); fake.settings.profileLimits.set(out.profile,{openrouter:reset});
  fake.settings.profilePools.set(cooled.profile,key(null)); fake.settings.profileCooldowns.set(cooled.profile,{openrouter:{'fake-model':reset}});
  const alone=await parts.keysOut(db);
  fake.settings.managed.length=0; fake.settings.batches.length=0;
  const read=await inReadScope(()=>parts.keysOut(db));
  assert.deepEqual(read,alone);
  assert.deepEqual([read.agentsOut[out.agent],read.agentsOut[cooled.agent]],[{openrouter:reset},{'openrouter/fake-model':reset}]);
  assert.deepEqual([fake.settings.batches.length,fake.settings.batches[1].filter(path=>path.startsWith('/api/model/options')).sort(),engineCalls(fake)],
   [2,[out,cooled].map(row=>`/api/model/options?profile=${row.profile}`).sort(),[]]);
 } finally { await fake.close(); }
});

// #2478, the production reading after the one call: the Providers part asked every profile's model list, and each is the
// dashboard's own work in one Python process (about 70 ms alone, 3.3 s for 19 eight at a time), though it reads only the
// shared space's while no subscription is held on some Agents alone. It asks the space's with the sign-ins, and an Agent's
// list only once the sign-ins say a subscription is read on it: one call for most Companies, two for one with such a sign-in.
test(`the Providers part of a Company of ${AGENTS} Agents asks for the model list of each profile it reads, and no other`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database();
  const lists=()=>fake.settings.batches.map(batch=>batch.filter(path=>path.startsWith('/api/model/options')||path.startsWith('/api/env/reveal')));
  const clear=()=>{ fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0; };
  const alone=await parts.providers(db);
  clear();
  assert.deepEqual(await inReadScope(()=>parts.providers(db)),alone,'the same answer');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batch');
  assert.deepEqual(lists(),[[`/api/model/options?profile=${space}`,`/api/env/reveal?profile=${space}&key=OPENCODE_GO_API_KEY`,`/api/env/reveal?profile=${space}&key=OPENCODE_GO_BASE_URL`]],
   'one call, with the shared space\'s model list and its key and address alone');
  // A ChatGPT sign-in an older version left on the Agents' own profiles, which the root does not hold, is read on them.
  delete fake.settings.defaultCredentials['openai-codex'];
  for(const row of people) fake.settings.profiles.get(row.profile).credentials['openai-codex']='agent-codex-token';
  const some=await parts.providers(db);
  assert.ok(some[`sub-openai-codex`],'the subscription is a Provider');
  clear();
  assert.deepEqual(await inReadScope(()=>parts.providers(db)),some,'the same answer');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batches');
  assert.equal(fake.settings.batches.length,2,'the sign-ins of the root and the profiles in the first call, and one once the sign-ins say which Agents\' lists are read (#3274)');
  assert.deepEqual(lists()[1].filter(path=>path.startsWith('/api/model/options')),people.map(row=>`/api/model/options?profile=${row.profile}`),'the Agents the sign-in is held on');
 } finally { await fake.close(); }
});

// #2478, the production reading after the one call: the Apps part asked every profile's catalogue, about 57 KB each and
// the Engine's own work in its one Python process (117 ms each, 2.4 s for 18 Agents), though a catalogue is the same list
// for every profile but for which of its servers the profile has and has on, which the profile's saved settings say. It
// asks the Company's own profile's catalogue once, and reads each Agent's apps as that Agent's own catalogue says them.
test(`the Apps part of a Company of ${AGENTS} Agents asks for one catalogue, and reads each Agent's apps as its own catalogue says them`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const servers=[{klaviyo:{url:'https://mcp.klaviyo.example/mcp',enabled:'off'}},{canva:{url:'https://mcp.canva.example/mcp'}},{notion:{url:'https://mcp.notion.example/mcp',enabled:false}},
   {figma:{}},{calendly:{url:'https://mcp.calendly.example/mcp',enabled:' Yes '}},{airtable:{url:'https://mcp.airtable.example/mcp',enabled:null}},{gamma:{url:'https://mcp.gamma.example/mcp',enabled:0}},
   {attio:{url:'https://mcp.attio.example/mcp',enabled:'maybe'}}];
  servers.forEach((held,at)=>{ fake.settings.profiles.get(people[at].profile).config.mcp_servers=held; });
  const target=await companyEngine(company);
  for(const row of people.slice(0,servers.length)) {
   forgetKept();
   const own=await target.on(row.profile).apps.read({test:false});
   assert.equal(own.state,'found');
   assert.deepEqual(await target.on(row.profile).apps.read({test:false}),own,`${row.name}: the same from the catalogue kept`);
   forgetKept();
   assert.deepEqual(await target.on(row.profile).apps.read({test:false,catalogOf:main}),own,`${row.name}: the same apps and states as its own catalogue gives`);
  }
  // A settings body that is no JSON is a failed read, never every App off; the profile's own catalogue read kept the
  // Engine's states so before.
  const garbled=people[0].profile;
  fake.settings.configGarbleAt.set(garbled,1);
  assert.equal((await target.on(garbled).apps.read({test:false,catalogOf:main})).state,'failed','unreadable settings: a failed read');
  // An `enabled` naming a variable (`${SWITCH}`) is expanded by the Engine before its catalogue reads it, from values
  // this read never sees: that profile's catalogue is read as its own.
  const referring=people[servers.length].profile;
  fake.settings.profiles.get(referring).config.mcp_servers={klaviyo:{url:'https://mcp.klaviyo.example/mcp',enabled:'${SWITCH}'}};
  fake.settings.managed.length=0;
  const asOwn=await target.on(referring).apps.read({test:false,catalogOf:main});
  assert.ok(fake.settings.managed.some(one=>one.path===`/api/mcp/catalog?profile=${referring}`),'its own catalogue is read');
  assert.deepEqual(asOwn,await target.on(referring).apps.read({test:false}),'and its apps are as that catalogue says them');
  delete fake.settings.profiles.get(referring).config.mcp_servers;
  const db=database();
  forgetKept(); fake.settings.managed.length=0; fake.settings.batches.length=0;
  const listed=await inReadScope(()=>parts.apps(db));
  assert.equal(fake.settings.batches.length,1);
  assert.deepEqual(fake.settings.batches[0].filter(path=>path.startsWith('/api/mcp/catalog')),[`/api/mcp/catalog?profile=${main}`],'one catalogue, the Company\'s own profile\'s');
  // Asked again it names none: the catalogue is the Engine image's own list, kept in the web process (#4354). The settings
  // that say what each profile has on are read each time.
  const catalogues=()=>[...fake.settings.batches.flat(),...fake.settings.managed.map(one=>String(one.path))].filter(path=>path.startsWith('/api/mcp/catalog'));
  const again=async()=>{ fake.settings.managed.length=0; fake.settings.batches.length=0; return inReadScope(()=>parts.apps(db)); };
  assert.deepEqual(await again(),listed,'the same list');
  assert.deepEqual(catalogues(),[],'no catalogue is read again');
  fake.settings.profiles.get(people[0].profile).config.mcp_servers={klaviyo:{url:'https://mcp.klaviyo.example/mcp'}};
  assert.notDeepEqual(await again(),listed,'an App turned on is seen, from the profile\'s own settings');
  assert.deepEqual(catalogues(),[]);
  // A write to the Engine drops it, as every kept read.
  dropEngine(target.address);
  await again();
  assert.equal(catalogues().length,1,'read once more after a write');
 } finally { await fake.close(); }
});

// A save, a Routine's form and a message read what the Providers offer outside any Settings part (#4403): the read makes its
// own scope then, so it is one call there too, not three for each Agent.
test(`which models a Company of ${AGENTS} Agents is offered is one call to the Engine whoever asks, and one more for the lists a key and a subscription share`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); const db=database();
  const asked=async(read=()=>readModelAccess(db,{company}))=>{ fake.settings.managed.length=0; fake.settings.batches.length=0;
   const access=await read(); assert.ok(access?.entries.length,'the Company is offered something');
   return {access,alone:engineCalls(fake),lists:fake.settings.batches.map(paths=>paths.filter(path=>path.startsWith('/api/model/options')))}; };
  // The seed's Anthropic key and sign-in share a provider: what each serves is read from the shared space's list.
  const shared=await asked();
  assert.deepEqual([shared.alone,shared.lists],[[],[[],[`/api/model/options?profile=${space}`]]]);
  assert.deepEqual((await asked(()=>inReadScope(()=>readModelAccess(db,{company})))).access,shared.access,'the same inside a part\'s own scope');
  delete fake.settings.profiles.get(space).env.ANTHROPIC_API_KEY;
  const apart=await asked();
  assert.deepEqual([apart.alone,apart.lists],[[],[[]]],'with none shared, no list is read');
 } finally { await fake.close(); }
});

// Settings › Tools (#4405): its three reads are routes of their own, outside the Settings parts, and each asked the Engine
// once for each Agent.
test(`the keys, the web search and the video backend of Settings › Tools are one call each for ${AGENTS} Agents`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); const db=database();
  fake.settings.profiles.get(people[2].profile).env.FIRECRAWL_API_KEY='test-only-exa';
  const once=async read=>{ fake.settings.managed.length=0; fake.settings.batches.length=0; const found=await inReadScope(read); assert.deepEqual([engineCalls(fake),fake.settings.batches.length],[[],1]); return found; };
  const web=await once(()=>readCompanyWebSearch(db,{company}));
  const video=await once(()=>readCompanyVideo(db,{company}));
  for(const read of [web,video]) { assert.equal(read.state,'found'); assert.equal(read.agents.length,AGENTS); }
  // The Mixture of Agents of Settings › Models, asked one call for each Agent until #4510.
  assert.equal((await once(()=>readCompanyMoa(db,{company}))).agents.length,AGENTS);
  // What every Agent's Routines did this week, on Numbers: a call for each Routine beside it until #4510.
  const {routine}=await createRoutine({address:fake.address,managementAddress:fake.managementAddress,key:'test-only-key',profile:people[1].profile},{name:'Leads',prompt:'Check the leads',schedule:'0 9 * * *'});
  const ran=Math.floor(Date.now()/1000)-3600;
  fake.settings.sessions.set(`cron_${routine.id}_${ran}`,{profile:people[1].profile,started_at:ran,ended_at:ran+60,active:false,messages:[]});
  // Its route is no Settings part: the read makes its own scope, or the plan would ask nothing.
  fake.settings.managed.length=0; fake.settings.batches.length=0;
  const week=await readCompanyRoutineWeek(db,{company,since:ran-7*86400});
  assert.deepEqual([engineCalls(fake),fake.settings.batches.length],[[],1]);
  assert.deepEqual([week.partial,week.agents.map(row=>[row.agent.name,row.routines.map(one=>[one.name,one.runs.length])])],[false,[[people[1].name,[['Leads',1]]]]]);
  const keys=await once(()=>readToolKeys(db,service,{company}));
  assert.deepEqual(keys.keys.find(key=>key.name==='FIRECRAWL_API_KEY').leftover.map(row=>row.name),[people[2].name],'each Agent\'s own keys are told apart');
  assert.deepEqual(keys.unknown,[]);
 } finally { await fake.close(); }
});

// #3274 (measured in #3268, reversing #3227's second call): the profiles' own sign-ins were asked in a second call once the
// root lacked a provider, so a Company with Claude alone on the root waited a whole round trip more on every cold visit of
// Settings › Providers. The root's four routes and every profile's own are one call, wherever the sign-ins are held; the
// profiles' answers are used only when the root lacks a provider, and both reads read what the calls one by one do.
test(`the sign-ins of a Company of ${AGENTS} Agents are one call holding the root's four routes and every profile's own, wherever the sign-ins are held`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database();
  const clear=()=>{ fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0; };
  const read=()=>readCompanySignIns(db,{company});
  const onRoot=await read();
  assert.deepEqual(Object.values(onRoot.signIns).map(one=>one.state),['connected','connected']);
  clear();
  assert.deepEqual(await inReadScope(read),onRoot,'the same answer');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batch');
  const signInRoutes=['/api/providers/oauth','/api/credentials/pool','/api/credentials/pool?profile=default','/api/plugins/gtmworks/account-states?profile=default',...[main,...people.map(row=>row.profile)].map(profile=>`/api/providers/oauth?profile=${profile}`)];
  assert.deepEqual(fake.settings.batches,[signInRoutes],'the root\'s four routes and every profile\'s own, in one call');
  // ChatGPT left by an older version on two Agents' own profiles, which the root does not hold.
  delete fake.settings.defaultCredentials['openai-codex'];
  for(const row of people.slice(0,2)) fake.settings.profiles.get(row.profile).credentials['openai-codex']='agent-codex-token';
  const some=await read();
  assert.equal(some.signIns['openai-codex'].state,'someAgentsOnly');
  clear();
  assert.deepEqual(await inReadScope(read),some,'the same answer');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batches');
  assert.deepEqual(fake.settings.batches,[signInRoutes],'the same one call once the root lacks a provider: no second call');
 } finally { await fake.close(); }
});

// The Models section reads five parts together, and several want the same routes (each profile's model list, the sign-ins,
// the variables): a route one part is asking is waited for by the others, never asked twice.
test(`the parts of Models read together ask the Engine for each route once, and read what they read apart`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database();
  const names=['signIns','keysOut','models','keys','providers','speech'];
  const read=name=>name==='keysOut'?readCompanyKeysOut(db,{company}):parts[name](db);
  const alone=await Promise.all(names.map(read));
  fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.batchedReads.length=0;
  const together=await Promise.all(names.map(name=>inReadScope(()=>read(name))));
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
test(`the Models page of a Company of ${AGENTS} Agents sharing an OpenCode Go key asks the Engine for the key in its one call, the provider once, and offers the same models`,async()=>{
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
  assert.equal(fake.settings.managed.filter(call=>call.path==='/api/env/reveal').length,2,'call by call, the Engine is asked for the shared space\'s key and address alone (#2997)');
  assert.equal(go.asked.length,1);
  assert.ok(alone.models.default.options.some(option=>option.served),'the models are marked as the provider serves them');
  holdKey('sk-go-test-in-one-call-0123456789');
  go.asked.length=0; fake.settings.managed.length=0; fake.settings.batches.length=0; fake.settings.reveals.length=0;
  const together=await inReadScope(()=>readCompanyModels(db,{company,owner:true}));
  assert.deepEqual(together,alone,'the same models');
  assert.deepEqual(engineCalls(fake),[],'no call to the Engine but the batch');
  assert.equal(fake.settings.batches.length,1);
  assert.equal(fake.settings.batches[0].filter(path=>path.startsWith('/api/env/reveal')).length,2,'the space\'s key and address asked in that one call');
  assert.deepEqual(go.asked,['Bearer sk-go-test-in-one-call-0123456789'],'the provider read once, with the key the Engine holds');
  // Each Agent's picker reads its own list in one call of its own; the provider is not asked again for the key they share.
  go.asked.length=0;
  for(const row of people.slice(0,3)) {
   fake.settings.batches.length=0;
   const own=await inReadScope(()=>readCompanyModels(db,{company,agent:row.agent,owner:true}));
   assert.equal(fake.settings.batches.length,1,`${row.name}: one call`);
   assert.deepEqual(own.models.agents[0].options.filter(option=>option.provider==='opencode-go').map(option=>option.model),['glm-5.3','gemini-4-argon'],'what the provider does not serve is not offered');
  }
  assert.equal(go.asked.length,0,'kept: the provider is not read again');
  assert.deepEqual(together.models.default.options.filter(option=>option.provider==='opencode-go').map(option=>option.model),['glm-5.3','gemini-4-argon']);
 } finally { await go.close(); await fake.close(); }
});

// #2997: the Models screen's first read asks only what it shows. Measured on the pinned image with 19 Agents, it asked 154
// routes: each Agent's model list (about 60 ms of the Engine's own work each), the Engine's description of its settings
// (118 KB each) and image backend; the routes are CPU-bound in the dashboard's one process. The description is read once,
// and no Agent's own list is read: each Agent's picker reads its own (\`agentModel\`).
test(`the Models screen's first read for ${AGENTS} Agents asks one settings description, the shared space's list alone, and the cheap reads of each profile`,async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database();
  fake.settings.batches.length=0;
  await inReadScope(()=>readCompanyModels(db,{company,owner:true}));
  assert.equal(fake.settings.batches.length,1);
  const asked=fake.settings.batches[0];
  const kind=path=>path.split('?')[0];
  const count=Object.fromEntries([...new Set(asked.map(kind))].map(route=>[route,asked.filter(path=>kind(path)===route).length]));
  assert.deepEqual(count,{
   '/api/profiles':1,'/api/config/defaults':1,'/api/config':1+AGENTS+AGENTS,'/api/config/schema':1,
   '/api/model/options':1,'/api/env/reveal':2,'/api/plugins/gtmworks/account-states':1,
   '/api/providers/oauth':1+AGENTS,'/api/credentials/pool':2,'/api/env':1,
   '/api/plugins/gtmworks/subscription-accounts':1,
  },'one description, the shared space\'s list, each profile\'s config and saved settings, no image backend (a part of its own, #4510), and the sign-ins of the root and each profile (#3274)');
  assert.deepEqual(asked.filter(path=>kind(path)==='/api/model/options'),[`/api/model/options?profile=${space}`]);
  assert.deepEqual(asked.filter(path=>kind(path)==='/api/config/schema'),[`/api/config/schema?profile=${main}`]);
  assert.equal(asked.length,1+1+1+2*AGENTS+1+1+2+1+1+AGENTS+2+1+1,`${asked.length} routes`);
  // One Agent's picker: its own list beside the space's, in its one call.
  fake.settings.batches.length=0;
  await inReadScope(()=>readCompanyModels(db,{company,agent:people[0].agent,owner:true}));
  assert.deepEqual(fake.settings.batches[0].filter(path=>kind(path)==='/api/model/options').sort(),[`/api/model/options?profile=${people[0].profile}`,`/api/model/options?profile=${space}`].sort());
 } finally { await fake.close(); }
});

test('one Agent\'s own usage is one call of its three routes',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const db=database(); const ask={company,agent:people[1].agent,days:30};
  const alone=await readAgentUsage(db,ask);
  assert.equal(alone.usage.byKind.routines,210,'its Routine\'s session of the period, by kind');
  fake.settings.managed.length=0; fake.settings.batches.length=0;
  assert.deepEqual(await inReadScope(()=>readAgentUsage(db,ask)),alone);
  assert.deepEqual([fake.settings.batches.map(batch=>batch.length),engineCalls(fake)],[[3],[]]);
 } finally { await fake.close(); }
});

// #2521: one route of the batch that never answers is the plugin's 504 for that route alone, inside the web side's deadline:
// the other 19 answers are kept and used, and the listener is not marked slow by the batch call. Nor by a second ask of the
// stalled route: that ordinary call waited 5 s more on the same stall, and its timeout made every chat and part of the
// listener wait its turn one at a time. The Agent reads as not answered, the read is no good one, and the browser asks again.
for(const [part,route] of [['routines','/api/cron/jobs'],['keysOut','/api/plugins/gtmworks/account-states']]) {
 test(`one stalled route of the ${part} of ${AGENTS} Agents is lost to that Agent alone: one call, no second ask, no slow listener`,async()=>{
  const fake=await engineServing(company);
  try {
   seed(fake);
   const db=database();
   const stalled=people[3].profile;
   const whole=await measuredRead(()=>inReadScope(()=>parts[part](db)));
   assert.equal(whole.good,true);
   fake.settings.managed.length=0; fake.settings.batches.length=0;
   fake.settings.batchedStall=path=>path===`${route}?profile=${stalled}`;
   const read=await measuredRead(()=>inReadScope(async()=>({value:await parts[part](db),lost:readStats()?.lost})));
   assert.equal(read.value.lost,1,'the stalled route is lost');
   assert.equal(read.good,false,'a read to be asked again, never kept over a good one');
   if(part==='routines') assert.deepEqual(read.value.value.agents.filter(one=>one.agent!==people[3].agent),whole.value.agents.filter(one=>one.agent!==people[3].agent),'every other Agent reads as it does whole');
   assert.equal(fake.settings.batches.length,1,'one batch call');
   assert.deepEqual(engineCalls(fake),[],'and no other call to the Engine');
   assert.equal(listenerHealth({address:fake.address,managementAddress:fake.managementAddress},'management').state,'answering','the listener is not marked slow');
  } finally { await fake.close(); }
 });
}
