import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { readModelAccess, readProviderModels, offeredModels, modelOffered } from '../lib/provider-models.mjs';
import { readCompanyModels, changeCompanySetting } from '../lib/engine-settings.mjs';
import { readAccountLimits } from '../lib/engine/models.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { setProviderKey } from '../lib/engine/providers.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';

// #620 (spec #611), #939 (spec #935): a model choice is offered once while at least one eligible Provider of its provider
// that is switched on lists it; a model has no switch of its own. Two Providers of one provider: the Company's Claude
// subscription (on the Engine's root profile) and its Anthropic key (in its shared space); a third, an OpenRouter key.
const company='10000000-0000-0000-0000-000000000001';
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const main=companyProfile(company);
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const seed=fake=>{
 for(const name of [space,main]) fake.settings.profiles.set(name,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},
  env:{ANTHROPIC_API_KEY:'sk-ant-test-0123456789abcdef',OPENROUTER_API_KEY:'sk-or-v1-test-0123456789abcdef'}});
 fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6','claude-sonnet-4-6'];
};
// The person's own session: which profiles are the Company's and whether they are its Owner. `rows` are switches an
// earlier version kept for single models (company_provider_models): still in the database, and never read (#939).
// `order` is the Owner's switches of whole Providers (#619), none unless the test gives them.
// `agents` are further Agents, each with its own profile, beside the main one.
function database({owner=true,rows=[],order=[],agents=[]}={}) {
 const calls=[]; const tables=[];
 const db={
  rpc:async(name,args)=>{
   calls.push({name,args});
   if(name==='is_company_owner') return {data:owner,error:null};
   if(name==='company_engine_target') return {data:[{profile:main,profiles:[main,...agents.map(row=>row.profile)]}],error:null};
   if(name==='company_key_profiles') return {data:[{profile:space,kind:'space',agent:null,name:null},{profile:main,kind:'company',agent:'a1',name:'Lead'},
    ...agents.map(row=>({profile:row.profile,kind:'agent',agent:row.agent,name:row.agent}))],error:null};
   if(name==='company_agent_models') return {data:[{agent:'a1',name:'Lead',profile:main,own:true,choosable:true},
    ...agents.map(row=>({agent:row.agent,name:row.agent,profile:row.profile,own:true,choosable:true}))],error:null};
   if(name==='log_engine_setting') return {data:null,error:null};
   return {data:null,error:{message:`unexpected ${name}`}};
  },
  from:table=>{ tables.push(table); return {select:()=>({eq:async(column,value)=>column!=='company_id'||value!==company?{data:null,error:{message:'unexpected'}}
   :table==='company_provider_models'?{data:rows.map(row=>({...row})),error:null}
   :table==='provider_order'?{data:order.map(row=>({...row})),error:null}:{data:null,error:{message:'unexpected'}}})}; },
 };
 return {db,calls,tables};
}
const pairs=options=>options.map(option=>`${option.provider}/${option.model}`);
// The Default's choices, from the Company's screen, and the first Agent's own, from its own read (#2997).
const ownerPicks=async(db,fake)=>{
 const read=await readCompanyModels(db,{company,owner:true});
 const own=await readCompanyModels(db,{company,agent:read.models.agents[0].id,owner:true});
 return {company:pairs(read.models.default.options),agent:pairs(own.models.agents[0].options)};
};
const access=async(db,fake)=>readModelAccess(db,{company});

test('every model a switched-on Provider lists is offered once, and a model switched off before the update is offered again (#939)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  // Sonnet was switched off on both Anthropic Providers by an earlier version, and OpenRouter's GPT on its key.
  const {db,calls,tables}=database({rows:[{entry:'sub-anthropic',model:'claude-sonnet-4-6',enabled:false},{entry:'key-anthropic',model:'claude-sonnet-4-6',enabled:false},
   {entry:'key-openrouter',model:'openai/gpt-5.5',enabled:false}]});
  assert.deepEqual(await readProviderModels(db,{company}),{
   'sub-anthropic':[{model:'claude-opus-4-6'},{model:'claude-sonnet-4-6'}],
   'key-anthropic':[{model:'claude-opus-4-6'},{model:'claude-sonnet-4-6'}],
   'key-openrouter':[{model:'anthropic/claude-opus-4.6'},{model:'openai/gpt-5.5'}],
  },'every model a Provider lists, with no switch');
  const every=['anthropic/claude-opus-4-6','anthropic/claude-sonnet-4-6','openrouter/anthropic/claude-opus-4.6','openrouter/openai/gpt-5.5'];
  const picks=await ownerPicks(db,fake);
  assert.deepEqual(picks.company,every,'one choice for each model, though two Providers offer it, and the switched-off ones are back');
  assert.deepEqual(picks.agent,every,'on the Agent too');
  const sonnet={provider:'anthropic',model:'claude-sonnet-4-6'};
  assert.equal(modelOffered(await access(db,fake),sonnet),true);
  assert.deepEqual(pairs(offeredModels([sonnet,sonnet,{provider:'openrouter',model:'openai/gpt-5.5'}],await access(db,fake))),['anthropic/claude-sonnet-4-6','openrouter/openai/gpt-5.5'],'in the chat\'s "+" menu, once');
  assert.equal((await changeCompanySetting(db,{company,agent:'a1',setting:'model',value:'anthropic/claude-sonnet-4-6'})).state,'written','an Agent can be given it');
  assert.ok(!tables.includes('company_provider_models'),'the old switches are never read');
  assert.ok(!calls.some(call=>call.name==='set_provider_model'));
  // A Manager reads the same list.
  assert.deepEqual(Object.keys(await readProviderModels(database({owner:false}).db,{company})).sort(),['key-anthropic','key-openrouter','sub-anthropic']);
 } finally { await fake.close(); }
});

test('a Provider the Company no longer has offers nothing, and an unread Engine offers no choice', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  // The Anthropic key is gone: only the subscription serves Anthropic.
  delete fake.settings.profiles.get(space).env.ANTHROPIC_API_KEY;
  const {db}=database({rows:[{entry:'sub-anthropic',model:'claude-opus-4-6',enabled:false}]});
  const found=await access(db,fake);
  assert.deepEqual(found.entries.map(entry=>entry.id),['sub-anthropic','key-openrouter']);
  assert.equal(modelOffered(found,{provider:'anthropic',model:'claude-opus-4-6'}),true,'a switch an earlier version kept decides nothing');
  assert.equal(modelOffered(found,{provider:'anthropic',model:'claude-sonnet-4-6'}),true);
  assert.equal(modelOffered(found,{provider:'deepseek',model:'deepseek-chat'}),false,'a provider no Provider serves is never offered');
  assert.deepEqual(offeredModels([{provider:'anthropic',model:'claude-opus-4-6'}],null),[],'unread, nothing is offered');
  fake.settings.modelOptionsFail=true;
  assert.equal(await readProviderModels(db,{company}),null);
 } finally { await fake.close(); }
});

test('a model only a switched-off Provider offers is never written, as the Company\'s applied default or an Agent\'s own', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  const {db}=database({order:[{provider:'openrouter',account:'key',place:null,enabled:false}]});
  assert.deepEqual(await changeCompanySetting(db,{company,agent:'a1',setting:'model',value:'openrouter/openai/gpt-5.5'}),{state:'notEnabled'});
  // The Company's default model is applied to every Agent (#938), and refuses it the same way.
  assert.deepEqual(await applyCompanySetting(db,{company,setting:'defaultModel',value:'openrouter/openai/gpt-5.5'}),{state:'notEnabled'});
  assert.equal(fake.settings.profiles.get(main).model,'claude-opus-4-6','the Engine holds the model it had');
  assert.ok(!fake.settings.managementRequests.some(request=>request.method==='PUT'&&request.path.endsWith('/model')),'nothing was asked of the Engine');
  const written=await changeCompanySetting(db,{company,agent:'a1',setting:'model',value:'anthropic/claude-sonnet-4-6'});
  assert.equal(written.state,'written',JSON.stringify(written));
 } finally { await fake.close(); }
});

test('a subscription signed in only on an Agent\'s profile lists its models from that profile', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  // An older version left the Claude sign-in on the Company's own profile only ("Partly connected"): the shared space
  // holds no sign-in, and its Anthropic key is gone, so it lists no Anthropic model.
  delete fake.settings.defaultCredentials.anthropic;
  delete fake.settings.profiles.get(space).env.ANTHROPIC_API_KEY;
  fake.settings.profiles.get(main).credentials.anthropic='test-only-claude-oauth';
  const {db}=database();
  const lists=await readProviderModels(db,{company});
  assert.deepEqual(lists['sub-anthropic'],[{model:'claude-opus-4-6'},{model:'claude-sonnet-4-6'}]);
  assert.equal(lists['key-anthropic'],undefined);
 } finally { await fake.close(); }
});

test('a partly connected subscription lists its own profile\'s models beside a shared-space key of its provider (#638)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  // The Claude sign-in an older version left on the Company's profile reaches Opus and Sonnet; the shared space's
  // Anthropic key reaches Opus only, so the space lists Opus alone for Anthropic.
  delete fake.settings.defaultCredentials.anthropic;
  fake.settings.profiles.get(main).credentials.anthropic='test-only-claude-oauth';
  const {db}=database();
  const lists=await readProviderModels(db,{company});
  assert.deepEqual(lists['sub-anthropic'],[{model:'claude-opus-4-6'},{model:'claude-sonnet-4-6'}]);
  assert.deepEqual(lists['key-anthropic'],[{model:'claude-opus-4-6'}]);
 } finally { await fake.close(); }
});

// #799: a sign-in an older version left on Agents' own profiles ("Partly connected") lists, beside a key of its provider,
// every model any of those profiles lists, each once; reading them adds no Engine read where no key shares its provider.
const writers=[{agent:'a2',profile:'cp-writer-0001'},{agent:'a3',profile:'cp-writer-0002'}];
const partlyConnected=fake=>{
 seed(fake);
 delete fake.settings.defaultCredentials.anthropic;
 fake.settings.subscriptionModels.anthropic=['claude-opus-4-6'];
 // Each writer holds the sign-in; only the second runs Haiku, so only its profile lists it. The shared space's key lists Opus.
 for(const [at,{profile}] of writers.entries()) fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:at?'claude-haiku-4-5':'claude-opus-4-6',
  key:fake.settings.key,config:{},credentials:{anthropic:'test-only-claude-oauth'},env:{}});
};
const listReads=fake=>fake.settings.managementRequests.filter(request=>request.path.startsWith('/api/model/options')).map(request=>request.path);

test('a partly connected subscription beside a key offers a model only a later Agent profile lists, once (#799)', async () => {
 const fake=await engineServing(company);
 try {
  partlyConnected(fake);
  const {db}=database({agents:writers});
  const lists=await readProviderModels(db,{company});
  assert.deepEqual(lists['sub-anthropic'],[{model:'claude-opus-4-6'},{model:'claude-haiku-4-5'}],'Opus, which every list holds, once; Haiku from the second profile');
  assert.deepEqual(lists['key-anthropic'],[{model:'claude-opus-4-6'}]);
  const haiku={provider:'anthropic',model:'claude-haiku-4-5'};
  fake.settings.managementRequests.length=0;
  assert.equal(modelOffered(await access(db,fake),haiku),true);
  assert.deepEqual(listReads(fake).sort(),[space,...writers.map(row=>row.profile)].map(name=>`/api/model/options?profile=${name}`).sort(),'each profile read once');
  const read=await readCompanyModels(db,{company,agent:'a3',owner:true});
  const writer=read.models.agents.find(row=>row.id==='a3');
  assert.ok(pairs(writer.options).includes('anthropic/claude-haiku-4-5'),'offered on the Agent whose subscription serves it');
  // A profile that cannot be read adds nothing and takes nothing away.
  fake.settings.profiles.delete(writers[0].profile);
  assert.deepEqual((await readProviderModels(db,{company}))['sub-anthropic'],[{model:'claude-opus-4-6'},{model:'claude-haiku-4-5'}]);
 } finally { await fake.close(); }
});

test('a partly connected subscription with no key beside it reads no more lists than one profile (#799)', async () => {
 const fake=await engineServing(company);
 try {
  partlyConnected(fake);
  delete fake.settings.profiles.get(space).env.ANTHROPIC_API_KEY;
  const {db}=database({agents:writers});
  const firstOnly=[space,writers[0].profile].map(name=>`/api/model/options?profile=${name}`);
  fake.settings.managementRequests.length=0;
  assert.ok(await access(db,fake));
  assert.deepEqual((await readProviderModels(db,{company}))['sub-anthropic'],[{model:'claude-opus-4-6'}],'the first profile that lists any, as before');
  assert.ok(listReads(fake).every(path=>firstOnly.includes(path)),'only the shared space and the first profile, as before: no later profile');
 } finally { await fake.close(); }
});

test('a fully connected subscription beside a key reads only the shared space\'s list (#799)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  const {db}=database({agents:writers});
  fake.settings.managementRequests.length=0;
  assert.ok(await access(db,fake));
  assert.deepEqual(listReads(fake),[`/api/model/options?profile=${space}`]);
 } finally { await fake.close(); }
});

test('a model listed only by a Provider that is switched off is offered nowhere, though another Provider of its provider is on (#735, #939)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  // As in #638: the Claude sign-in on the Company's profile reaches Opus and Sonnet, the shared space's Anthropic key Opus
  // only. The key does not list Sonnet; with the subscription switched off, that must not keep Sonnet offered.
  delete fake.settings.defaultCredentials.anthropic;
  fake.settings.profiles.get(main).credentials.anthropic='test-only-claude-oauth';
  // The Engine does not list the root's accounts, so a Claude account switched off switches the subscription off.
  fake.settings.poolNamedFail=true;
  const sonnet={provider:'anthropic',model:'claude-sonnet-4-6'}; const opus={provider:'anthropic',model:'claude-opus-4-6'};
  assert.ok(modelOffered(await access(database().db,fake),sonnet),'on the subscription, Sonnet is offered');
  const {db}=database({order:[{provider:'anthropic',account:'c1aude',place:null,enabled:false}],rows:[{entry:'key-anthropic',model:opus.model,enabled:false}]});
  const found=await access(db,fake);
  assert.deepEqual(found.entries.map(entry=>entry.id).sort(),['key-anthropic','key-openrouter'],'the subscription is switched off');
  assert.equal(modelOffered(found,sonnet),false,'the key does not keep Sonnet offered');
  assert.equal(modelOffered(found,opus),true,'Opus, which the key lists, stays, whatever switch an earlier version kept for it');
  assert.deepEqual(pairs(offeredModels([sonnet,opus],found)),['anthropic/claude-opus-4-6'],'not in the chat\'s "+" menu');
  const picks=await ownerPicks(db,fake);
  assert.ok(!picks.company.includes('anthropic/claude-sonnet-4-6')&&!picks.agent.includes('anthropic/claude-sonnet-4-6'),'nor on Agents');
  assert.deepEqual(await changeCompanySetting(db,{company,agent:'a1',setting:'model',value:'anthropic/claude-sonnet-4-6'}),{state:'notEnabled'});
  assert.deepEqual(await applyCompanySetting(db,{company,setting:'fallbackModel',value:'anthropic/claude-sonnet-4-6'}),{state:'notEnabled'},'nor as the Fallback model');
 } finally { await fake.close(); }
});

test('a Provider the Owner switched off offers nothing, and a subscription goes only once every account of it is off (#619)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  fake.settings.defaultPool.anthropic=[{id:'c1aude',label:'',auth_type:'oauth',source:'manual:hermes_pkce',priority:0,access_token:'test-only-claude-a'},
   {id:'c2aude',label:'',auth_type:'oauth',source:'manual:hermes_pkce',priority:1,access_token:'test-only-claude-b'}];
  const off=(provider,account)=>({provider,account,place:null,enabled:false});
  const ids=async order=>(await access(database({order}).db,fake)).entries.map(entry=>entry.id).sort();
  assert.deepEqual(await ids([]),['key-anthropic','key-openrouter','sub-anthropic'],'every Provider on by default');
  assert.deepEqual(await ids([off('openrouter','key')]),['key-anthropic','sub-anthropic'],'a key switched off offers nothing');
  assert.deepEqual(await ids([off('anthropic','c1aude')]),['key-anthropic','key-openrouter','sub-anthropic'],'one Claude account off: the other still serves');
  const found=await access(database({order:[off('anthropic','c1aude'),off('anthropic','c2aude'),off('anthropic','key')]}).db,fake);
  assert.deepEqual(found.entries.map(entry=>entry.id),['key-openrouter'],'both accounts and the key off: no Claude choice is offered');
  assert.equal(modelOffered(found,{provider:'anthropic',model:'claude-opus-4-6'}),false);
  // With every Claude Provider off, their lists are not needed: one that cannot be read leaves the choice refused, not unread.
  fake.settings.modelOptionsFail=true;
  const unread=await access(database({order:[off('anthropic','c1aude'),off('anthropic','c2aude'),off('anthropic','key')]}).db,fake);
  assert.ok(unread,'no list read was needed');
  assert.equal(modelOffered(unread,{provider:'anthropic',model:'claude-opus-4-6'}),false);
  fake.settings.modelOptionsFail=false;
  // The details still list every Provider's models, switched off or not.
  assert.deepEqual(Object.keys(await readProviderModels(database({order:[off('anthropic','key')]}).db,{company})).sort(),['key-anthropic','key-openrouter','sub-anthropic']);
 } finally { await fake.close(); }
});

test('an order that could not be read offers nothing, and an unlisted subscription is offered only while none of its accounts is off (#619)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  const broken=database(); const from=broken.db.from;
  broken.db.from=table=>table==='provider_order'?{select:()=>({eq:async()=>({data:null,error:{message:'down'}})})}:from(table);
  assert.equal(await access(broken.db,fake),null,'a switch that cannot be read never reads as on');
  assert.equal((await readCompanyModels(broken.db,{company,owner:true})).models.default.options,null,'the Owner\'s choices are unread then, not none (#2965)');
  // The Engine answers whether Claude is signed in but does not list its accounts.
  fake.settings.poolNamedFail=true;
  const ids=async order=>(await access(database({order}).db,fake)).entries.map(entry=>entry.id).sort();
  assert.deepEqual(await ids([]),['key-anthropic','key-openrouter','sub-anthropic'],'with nothing switched off it is offered');
  assert.deepEqual(await ids([{provider:'anthropic',account:'c1aude',place:null,enabled:false}]),['key-anthropic','key-openrouter'],
   'with an account of its kind off, which ones it holds is unknown: not offered');
  assert.deepEqual(await ids([{provider:'anthropic',account:'key',place:null,enabled:false}]),['key-openrouter','sub-anthropic'],'a key switched off says nothing of the subscription');
 } finally { await fake.close(); }
});

// #643: OpenCode Go serves its key only part of the Engine's catalogue; the Engine merges its own older ids into the list,
// and OpenCode refuses each of those. A fake OpenCode Go, which the profile's OPENCODE_GO_BASE_URL points at as the
// Engine's own route does, lists what the key is served.
async function fakeOpenCode({served,status=200,rows}) {
 const { createServer }=await import('node:http');
 const asked=[];
 const server=createServer((request,response)=>{
  asked.push({path:request.url,authorization:request.headers.authorization});
  response.writeHead(status,{'Content-Type':'application/json'});
  response.end(JSON.stringify(status===200?{object:'list',data:rows??served.map(id=>({id,object:'model',owned_by:'opencode'}))}:{error:'down'}));
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 return {base:`http://127.0.0.1:${server.address().port}/zen/go/v1`,asked,close:()=>new Promise(done=>server.close(done))};
}
const goKey='sk-go-test-0123456789abcdef';
const seedGo=(fake,base)=>{
 seed(fake);
 fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
 fake.settings.providerModels['opencode-go']=['mimo-v2-omni','glm-5.3','kimi-k2.5','gemini-4-argon'];
 for(const name of [space,main]) Object.assign(fake.settings.profiles.get(name).env,{OPENCODE_GO_API_KEY:goKey,OPENCODE_GO_BASE_URL:base});
};

test('an OpenCode Go key offers only the models OpenCode serves it, in Settings and in the pickers', async () => {
 const fake=await engineServing(company); const go=await fakeOpenCode({served:['glm-5.3','gemini-4-argon','qwen-4']});
 try {
  seedGo(fake,go.base);
  const {db}=database();
  const lists=await readProviderModels(db,{company});
  assert.deepEqual(lists['key-opencode-go'],[{model:'glm-5.3',served:true},{model:'gemini-4-argon',served:true}],'the Engine\'s ids OpenCode does not serve are gone');
  assert.deepEqual(lists['key-openrouter'],[{model:'anthropic/claude-opus-4.6'},{model:'openai/gpt-5.5'}],'another provider keeps the Engine\'s list');
  const picks=await ownerPicks(db,fake);
  assert.deepEqual(picks.company.filter(pair=>pair.startsWith('opencode-go/')),['opencode-go/glm-5.3','opencode-go/gemini-4-argon']);
  assert.deepEqual(picks.agent.filter(pair=>pair.startsWith('opencode-go/')),['opencode-go/glm-5.3','opencode-go/gemini-4-argon']);
  assert.ok(go.asked.every(request=>request.path==='/zen/go/v1/models'&&request.authorization===`Bearer ${goKey}`),'asked with the key the profile holds');
 } finally { await go.close(); await fake.close(); }
});

// #2698: the Engine's whole list holds models OpenCode refuses, so a served list that could not be read is a Settings read
// that failed (asked again, the last good one kept), never the Engine's list offered as the Default and Fallback model.
test('an OpenCode Go list that cannot be read is unread in Settings, never the Engine\'s whole list', async () => {
 const fake=await engineServing(company); const go=await fakeOpenCode({served:[],status:503});
 try {
  seedGo(fake,go.base);
  const {db}=database();
  assert.equal(await readProviderModels(db,{company}),null,'the Providers\' models are unread');
  // #3020: only the choices are unread; the part, with what each profile holds, is read.
  const read=await readCompanyModels(db,{company,owner:true});
  assert.equal(read.models.default.options,null,'the Default\'s and the Fallback\'s choices are unread');
  assert.equal((await readCompanyModels(db,{company,agent:read.models.agents[0].id,owner:true})).models.agents[0].options,null,'and each Agent\'s');
 } finally { await go.close(); await fake.close(); }
});

// #2965: an unread served list is unread only where Settings draws the lists. The access check the Agent model writer and
// the Conversation's admission use keeps checking which Providers are switched on, with the Engine's list as before.
test('an OpenCode Go list that cannot be read still refuses a model of a switched-off Provider', async () => {
 const fake=await engineServing(company); const go=await fakeOpenCode({served:[],status:503});
 try {
  seedGo(fake,go.base);
  const {db}=database({order:[{provider:'openrouter',account:'key',place:null,enabled:false}]});
  const found=await readModelAccess(db,{company});
  assert.ok(found,'the access check is read, though Settings\' lists are unread');
  assert.equal(modelOffered(found,{provider:'openrouter',model:'openai/gpt-5.5'}),false,'the switched-off key offers nothing');
  assert.equal(modelOffered(found,{provider:'anthropic',model:'claude-sonnet-4-6'}),true);
  assert.deepEqual(await changeCompanySetting(db,{company,agent:'a1',setting:'model',value:'openrouter/openai/gpt-5.5'}),{state:'notEnabled'});
  assert.equal(await readProviderModels(db,{company}),null,'Settings\' lists stay unread');
 } finally { await go.close(); await fake.close(); }
});

// #2698: an embedding model cannot answer a chat, so no list offers one as an Agent's model.
test('an embedding model the Engine lists is offered nowhere', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  fake.settings.providerModels.openrouter=[...fake.settings.providerModels.openrouter,'openai/text-embedding-3-large','qwen/qwen3-embedding-8b'];
  const {db}=database();
  const lists=await readProviderModels(db,{company});
  assert.deepEqual(lists['key-openrouter'],[{model:'anthropic/claude-opus-4.6'},{model:'openai/gpt-5.5'}]);
  const picks=await ownerPicks(db,fake);
  assert.ok(![...picks.company,...picks.agent].some(pair=>/embed/i.test(pair)),'no embedding model is a choice');
 } finally { await fake.close(); }
});

test('giving an OpenCode Go key sets the Company\'s model to one OpenCode serves, and to the Engine\'s first when OpenCode cannot say', async () => {
 for(const [status,expected] of [[200,'glm-5.3'],[503,'mimo-v2-omni']]) {
  const fake=await engineServing(company); const go=await fakeOpenCode({served:['gemini-4-argon','glm-5.3'],status});
  try {
   seedGo(fake,go.base);
   for(const name of [space,main]) { delete fake.settings.profiles.get(name).env.OPENCODE_GO_API_KEY; }
   Object.assign(fake.settings.profiles.get(main),{provider:'auto',model:''});
   const set=await setProviderKey(install(fake),{space,profiles:[main],provider:'opencode-go',value:goKey});
   assert.equal(set.state,'written');
   assert.equal(set.model,expected,'the first of the Engine\'s list that OpenCode serves');
   assert.deepEqual(set.profiles,{[main]:'written'});
   const profile=fake.settings.profiles.get(main);
   assert.deepEqual([profile.provider,profile.model],['opencode-go',expected]);
  } finally { await go.close(); await fake.close(); }
 }
});

test('an OpenCode Go key is sent only over HTTPS or to this machine, and an address that is neither keeps the Engine\'s list', async () => {
 const fake=await engineServing(company);
 try {
  seedGo(fake,'http://opencode.example/zen/go/v1');
  const {db}=database();
  const lists=await readProviderModels(db,{company});
  assert.deepEqual(lists['key-opencode-go'].map(row=>row.model),['mimo-v2-omni','glm-5.3','kimi-k2.5','gemini-4-argon']);
 } finally { await fake.close(); }
});

test('an OpenCode Go key served no model offers none, and an address the Engine could not read is not swapped for OpenCode\'s own', async () => {
 const fake=await engineServing(company); const go=await fakeOpenCode({served:[]});
 try {
  seedGo(fake,go.base);
  const {db}=database();
  assert.deepEqual((await readProviderModels(db,{company}))['key-opencode-go'],[],'OpenCode answered that it serves none');
  for(const name of [space,main]) delete fake.settings.profiles.get(name).env.OPENCODE_GO_API_KEY;
  Object.assign(fake.settings.profiles.get(main),{provider:'auto',model:''});
  const set=await setProviderKey(install(fake),{space,profiles:[main],provider:'opencode-go',value:goKey});
  assert.deepEqual([set.model,set.profiles[main]],[null,'noModel'],'no model OpenCode refuses is set');
 } finally { await go.close(); await fake.close(); }
});

// #2965: an empty address the Engine read is the profile naming none, so OpenCode's own address is asked, as the Engine
// itself would send the key there; only an address the Engine could not read is unread.
test('an empty OpenCode Go address reads OpenCode\'s own address, not an unread list', async () => {
 const fake=await engineServing(company);
 const real=globalThis.fetch; const asked=[];
 globalThis.fetch=async(url,init)=>{
  if(String(url).startsWith('https://opencode.ai/')) { asked.push(String(url)); return new Response(JSON.stringify({object:'list',data:[{id:'kimi-k2.5',object:'model'}]}),{status:200,headers:{'Content-Type':'application/json'}}); }
  return real(url,init);
 };
 try {
  seedGo(fake,'');
  const {db}=database();
  const lists=await readProviderModels(db,{company});
  assert.ok(lists,'not unread');
  assert.deepEqual(lists['key-opencode-go'],[{model:'kimi-k2.5',served:true}]);
  assert.deepEqual(asked,['https://opencode.ai/zen/go/v1/models']);
 } finally { globalThis.fetch=real; await fake.close(); }
});

test('an OpenCode Go address the Engine could not read is unread rather than asking OpenCode\'s own address', async () => {
 const fake=await engineServing(company); const go=await fakeOpenCode({served:['glm-5.3']});
 try {
  seedGo(fake,go.base);
  fake.settings.revealFail.add('OPENCODE_GO_BASE_URL');
  const {db}=database();
  // Every address this process asks, so a read of OpenCode's public address would show.
  const real=globalThis.fetch; const asked=[];
  globalThis.fetch=(url,init)=>{ asked.push(String(url)); return real(url,init); };
  try {
   assert.equal(await readProviderModels(db,{company}),null,'unread, not the Engine\'s list (#2698)');
  } finally { globalThis.fetch=real; }
  assert.deepEqual(asked.filter(url=>url.includes('/models')&&!url.includes('/api/model/options')),[],'neither OpenCode\'s own address nor the unread one is asked');
 } finally { await go.close(); await fake.close(); }
});

test('an OpenCode Go list whose rows name no model is not read as serving none: it is unread', async () => {
 const fake=await engineServing(company); const go=await fakeOpenCode({served:[],rows:[{},{id:''},{object:'model'}]});
 try {
  seedGo(fake,go.base);
  const {db}=database();
  assert.equal(await readProviderModels(db,{company}),null);
 } finally { await go.close(); await fake.close(); }
});

test('the Company\'s models read says when each provider whose accounts are all out is back, for every Role (#2705)', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  fake.settings.providerLimits.anthropic='2026-12-13T21:40:00+00:00';
  for(const owner of [true,false]) {
   const read=await readCompanyModels(database({owner}).db,{company,owner});
   assert.deepEqual(read.models.limits,{anthropic:'2026-12-13T21:40:00.000Z'},owner?'the Owner':'a Member');
  }
  // A list the Engine does not answer leaves the times unread, never "nothing is out".
  fake.settings.modelOptionsFail=true;
  const unread=await readCompanyModels(database({owner:false}).db,{company,owner:false});
  assert.equal(unread.models.limits,null);
  // One Agent's page reads no such line.
  fake.settings.modelOptionsFail=false;
  assert.equal('limits' in (await readCompanyModels(database().db,{company,agent:'a1',owner:true})).models,false);
 } finally { await fake.close(); }
});

// #3997: the gallery and a new chat's composer say the provider's limit before a press. The read keeps a provider whose
// Engine named no reset as null, so the screen shows the limit without inventing a time, and filters a reset already past.
test('the provider limit read keeps a provider with no reset time as null, and reads no limit as none', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection={...install(fake),profile:main};
  fake.settings.providerLimits.anthropic='2026-12-13T21:40:00+00:00';
  assert.deepEqual(await readAccountLimits(connection),{anthropic:'2026-12-13T21:40:00.000Z'});
  fake.settings.providerLimits.anthropic='';
  assert.deepEqual(await readAccountLimits(connection),{anthropic:null});
  delete fake.settings.providerLimits.anthropic;
  assert.deepEqual(await readAccountLimits(connection),{});
  fake.settings.modelOptionsFail=true;
  assert.equal(await readAccountLimits(connection),null);
 } finally { await fake.close(); }
});
