import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { readCompanyModels } from '../lib/engine-settings.mjs';
import { provideAgent } from '../lib/engine/agents.mjs';
import { readImageBackend, writeImageBackend } from '../lib/engine/media-backends.mjs';
import { imageProviderSetting } from '../lib/image-provider.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #1131 (spec #1126; vault decision 0099): an Agent makes images with the Company's ChatGPT sign-in, with no new key. The
// Engine's own image backend route says which rows a profile can use now and which one it uses; gtmworks applies the row
// an Administrator picks to every Agent's profile and keeps none of it. A Company with no row says so on the screen, and
// a new Agent starts with the main Agent's backend.
const company='10000000-0000-0000-0000-000000001131';
const co=companyProfile(company);
const writer='ag-000000000000000000000000000a1131'; const ads='ag-000000000000000000000000000b1132';
const agents=[{agent:'a0',name:'Lead',profile:co,main:true},{agent:'a1',name:'Writer',profile:writer}];
const connection=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile});
const signedIn=fake=>{ fake.settings.defaultCredentials['openai-codex']='test-codex-token'; };
const profile=(config={})=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config,credentials:{},env:{}});
const imageAt=(fake,name)=>fake.settings.profiles.get(name)?.config?.image_gen?.provider??fake.settings.defaultConfig?.image_gen?.provider??null;

test('the Engine names the image backend in use and only the rows it can use now',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(writer,profile({image_gen:{provider:'openai-codex'}}));
  // No sign-in and no key: the ChatGPT and FAL rows are listed by the Engine but neither can run, so gtmworks offers none.
  assert.deepEqual(await readImageBackend(connection(fake,writer)),{state:'found',active:'OpenAI (Codex auth)',options:[]});
  signedIn(fake);
  fake.settings.profiles.get(writer).env.FAL_KEY='fal-test-key';
  assert.deepEqual(await readImageBackend(connection(fake,writer)),{state:'found',active:'OpenAI (Codex auth)',
   options:[{name:'FAL.ai',chatgpt:false},{name:'OpenAI (Codex auth)',chatgpt:true}]});
  // The picker writes the Engine's own row and the read-back names it; a row the Engine does not know is refused.
  assert.deepEqual(await writeImageBackend(connection(fake,writer),'FAL.ai'),{state:'saved'});
  assert.equal(imageAt(fake,writer),'fal');
  assert.equal((await readImageBackend(connection(fake,writer))).active,'FAL.ai');
  assert.deepEqual(await writeImageBackend(connection(fake,writer),'No such backend'),{state:'failed'});
  assert.equal((await readImageBackend(connection(fake,'nobody'))).state,'failed');
  // A stale Engine answers the pick and keeps the old value: the read-back is the answer, never the 200 alone.
  fake.settings.staleConfig=true;
  assert.equal((await writeImageBackend(connection(fake,writer),'OpenAI (Codex auth)')).state,'mismatch');
  fake.settings.staleConfig=false;
  assert.equal((await writeImageBackend(connection(fake,writer),'OpenAI (Codex auth)')).state,'saved');
 } finally { await fake.close(); }
});

/** The Administrator's session: the apply logs one row per Agent written. */
function session({owner=true,listed=agents}={}) {
 const asked=[];
 return {asked,
  rpc:async(name,args)=>{
   asked.push({name,args});
   if(name==='is_company_owner') return {data:owner,error:null};
   if(name==='company_app_agents') return {data:listed,error:null};
   if(name==='company_engine_target') return {data:[{profile:co,profiles:listed.map(row=>row.profile)}],error:null};
   if(name==='log_engine_setting') return {data:null,error:null};
   return {data:null,error:{code:'P0001',message:`unexpected ${name}`}};
  }};
}
const logged=db=>db.asked.filter(call=>call.name==='log_engine_setting').map(call=>call.args);

test('an Administrator applies the Company\'s image backend to every Agent, and each Agent written is one Activity row',async()=>{
 const fake=await engineServing(company); signedIn(fake);
 try {
  for(const name of [co,writer]) fake.settings.profiles.set(name,profile());
  const db=session();
  const answer=await applyCompanySetting(db,{company,setting:'imageProvider',value:'OpenAI (Codex auth)'});
  assert.deepEqual(answer,{state:'applied',value:'OpenAI (Codex auth)',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'}]});
  assert.equal(imageAt(fake,co),'openai-codex');
  assert.equal(imageAt(fake,writer),'openai-codex');
  // The log is gtmworks's own row, written with the Administrator's session; its actor is the person who called the RPC.
  assert.deepEqual(logged(db),[
   {c:company,agent:'a0',setting:'image_provider',old_value:null,new_value:'OpenAI (Codex auth)'},
   {c:company,agent:'a1',setting:'image_provider',old_value:null,new_value:'OpenAI (Codex auth)'}]);
  assert.deepEqual(db.asked.filter(call=>call.name!=='is_company_owner'&&call.name!=='company_app_agents'&&call.name!=='company_engine_target'&&call.name!=='log_engine_setting'),[]);
  // A second apply writes only what differs.
  fake.settings.profiles.get(writer).config.image_gen={provider:'fal'};
  const again=session();
  const second=await applyCompanySetting(again,{company,setting:'imageProvider',value:'OpenAI (Codex auth)'});
  assert.deepEqual(second.agents.map(row=>row.outcome),['unchanged','written']);
  assert.deepEqual(logged(again).map(row=>row.agent),['a1']);
  // A Company whose Engine offers no usable row, a Manager, a malformed value and no Engine write nothing.
  const noBackend=session();
  fake.settings.defaultCredentials={}; fake.settings.defaultEnv={};
  assert.deepEqual(await applyCompanySetting(noBackend,{company,setting:'imageProvider',value:'OpenAI (Codex auth)'}),{state:'notEnabled'});
  assert.deepEqual(logged(noBackend),[]);
  const manager=session({owner:false});
  assert.deepEqual(await applyCompanySetting(manager,{company,setting:'imageProvider',value:'OpenAI (Codex auth)'}),{state:'notAllowed'});
  for(const value of ['', '  ', 7, null, 'OpenAI\n(Codex auth)'])
   assert.deepEqual(await applyCompanySetting(session(),{company,setting:'imageProvider',value}),{state:'invalid'},String(value));
  assert.deepEqual(await withNoEngine(company,()=>applyCompanySetting(session(),{company,setting:'imageProvider',value:'OpenAI (Codex auth)'})),{state:'noEngine'});
 } finally { await fake.close(); }
});

test('an Agent the Engine says cannot use the chosen backend is named missing, never written or counted as holding it',async()=>{
 const fake=await engineServing(company); signedIn(fake);
 try {
  for(const name of [co,writer]) fake.settings.profiles.set(name,profile());
  // Only the main Agent has the FAL key; the ChatGPT sign-in serves both, so FAL is offered by the Company but not by
  // the writer's own Engine profile.
  fake.settings.profiles.get(co).env.FAL_KEY='fal-test-key';
  const db=session();
  const answer=await applyCompanySetting(db,{company,setting:'imageProvider',value:'FAL.ai'});
  assert.deepEqual(answer,{state:'applied',value:'FAL.ai',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'missing'}]});
  assert.equal(imageAt(fake,co),'fal');
  assert.equal(imageAt(fake,writer),null,'the writer is not written the value it cannot use');
  assert.deepEqual(logged(db).map(row=>row.agent),['a0'],'only an Agent written is logged');
  // An Agent that already holds the value but lacks its credential now is still named missing, never unchanged.
  fake.settings.profiles.get(writer).config.image_gen={provider:'fal'};
  const again=session();
  const second=await applyCompanySetting(again,{company,setting:'imageProvider',value:'FAL.ai'});
  assert.deepEqual(second.agents.map(row=>row.outcome),['unchanged','missing']);
  assert.deepEqual(logged(again),[]);
 } finally { await fake.close(); }
});

test('a new Agent starts with the main Agent\'s image backend in the worker path',async()=>{
 const fake=await fakeHermes();
 try {
  signedIn(fake); fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.profiles.set(co,profile({image_gen:{provider:'openai-codex'}}));
  assert.deepEqual(await provideAgent(connection(fake,co),{name:writer,instructions:'Write.',mainAgent:co}),{state:'provided'});
  assert.equal(imageAt(fake,writer),'openai-codex');
  // The plugin's own creation path is exercised on the pinned Engine (docs/engine-probes/image-provider.md): a marked
  // session's gtmworks_make_agent makes a profile whose saved config holds the main Agent's image_gen.provider.
 } finally { await fake.close(); }
});

test('a Company with a Gemini key is offered the plugin\'s fallback backend for every Agent, and a new Agent starts with it',async()=>{
 const fake=await engineServing(company); signedIn(fake);
 const fallback='OpenAI, then Gemini when OpenAI is out';
 try {
  for(const name of [co,writer]) fake.settings.profiles.set(name,profile());
  // Without a Gemini key the row is the Engine's but never offered.
  assert.equal((await readImageBackend(connection(fake,writer))).options.some(option=>option.name===fallback),false);
  assert.deepEqual(await applyCompanySetting(session(),{company,setting:'imageProvider',value:fallback}),{state:'notEnabled'});
  for(const name of [co,writer]) fake.settings.profiles.get(name).env.GEMINI_API_KEY='test-gemini-key';
  assert.deepEqual((await readImageBackend(connection(fake,writer))).options.find(option=>option.name===fallback),{name:fallback,chatgpt:false});
  const answer=await applyCompanySetting(session(),{company,setting:'imageProvider',value:fallback});
  assert.deepEqual(answer.agents.map(row=>row.outcome),['written','written']);
  assert.equal(imageAt(fake,co),'codex-gemini');
  assert.equal(imageAt(fake,writer),'codex-gemini');
  // A new Agent is given the main Agent's `image_gen.provider` (lib/engine/agents.mjs): the backend is the plugin's on
  // every profile, so the name resolves there too.
  const next='ag-000000000000000000000000000c3697';
  fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  assert.deepEqual(await provideAgent(connection(fake,co),{name:next,instructions:'Draw.',mainAgent:co}),{state:'provided'});
  assert.equal(imageAt(fake,next),'codex-gemini');
 } finally { await fake.close(); }
});

test('the Company\'s models read carries what makes images and what each Agent uses, and says so when there is none',async()=>{
 const fake=await engineServing(company); signedIn(fake);
 try {
  for(const name of [co,writer]) fake.settings.profiles.set(name,profile({image_gen:{provider:'openai-codex'}}));
  fake.settings.profiles.set(ads,profile());
  const rows=[{agent:'a0',name:'Lead',profile:co,own:true,choosable:true},{agent:'a1',name:'Writer',profile:writer,own:true,choosable:true},
   {agent:'a2',name:'Ads',profile:ads,own:true,choosable:true}];
  const db={rpc:async(name,args)=>{
   if(name==='company_engine_target') return {data:[{profile:co,profiles:rows.map(row=>row.profile)}],error:null};
   if(name==='company_agent_models') return {data:rows,error:null};
   return {data:null,error:{message:`unexpected ${name} ${args?.c??''}`}};
  }};
  const read=await readCompanyModels(db,{company,owner:false});
  assert.deepEqual(read.models.images,{options:[{name:'OpenAI (Codex auth)',chatgpt:true}]});
  assert.deepEqual(read.models.agents.map(agent=>agent.image),[{name:'OpenAI (Codex auth)'},{name:'OpenAI (Codex auth)'},{name:null}]);
  // A Company with no sign-in or key has no row to offer, and the screen has its own line for that.
  fake.settings.defaultCredentials={};
  assert.deepEqual((await readCompanyModels(db,{company,owner:false})).models.images,{options:[]});
  // A single Agent's page asks for no image choices; its own value is still read for the Company's screen only.
  assert.equal('images' in (await readCompanyModels(db,{company,agent:'a0',owner:false})).models,false);
 } finally { await fake.close(); }
});

test('the image backend is a Company setting like the others, and its parse takes only the Engine\'s own row name',async()=>{
 assert.equal(imageProviderSetting.log,'image_provider');
 assert.equal(imageProviderSetting.parse('OpenAI (Codex auth)'),'OpenAI (Codex auth)');
 for(const bad of ['', ' x', 'x ', 'x\ny', 'x'.repeat(201), 7, null, undefined]) assert.equal(imageProviderSetting.parse(bad),undefined,String(bad));
});
