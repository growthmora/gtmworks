import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { provideAgent } from '../lib/engine/agents.mjs';
import { readVideoBackend, writeVideoBackend } from '../lib/engine/media-backends.mjs';
import { readCompanyVideo } from '../lib/video-provider.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #3707, the Models slice (docs/engine-probes/models.md M3): what every Agent makes videos with, the Engine's own video
// backend of each Agent's profile, picked through its toolset picker and applied to every Agent at once by an
// Administrator. Only a row the Engine says can run now is offered; the Nous subscription row never is (#1361).
const company='10000000-0000-0000-0000-000000003707';
const co=companyProfile(company);
const writer='ag-000000000000000000000000000a3707';
const agents=[{agent:'a0',name:'Lead',profile:co,main:true},{agent:'a1',name:'Writer',profile:writer}];
const connection=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile});
const profile=(config={},env={})=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config,credentials:{},env});
const videoAt=(fake,name)=>fake.settings.profiles.get(name)?.config?.video_gen?.provider??null;
function session({owner=true}={}) {
 const asked=[];
 return {asked,rpc:async(name,args)=>{
  asked.push({name,args});
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='company_engine_target') return {data:[{profile:co,profiles:agents.map(row=>row.profile)}],error:null};
  if(name==='log_engine_setting') return {data:null,error:null};
  return {data:null,error:{code:'P0001',message:`unexpected ${name}`}};
 }};
}
const logged=db=>db.asked.filter(call=>call.name==='log_engine_setting').map(call=>call.args);

test('the Engine names the video backend in use and only the rows it can use now, never the Nous row',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(writer,profile());
  assert.deepEqual(await readVideoBackend(connection(fake,writer)),{state:'found',active:null,options:[]});
  fake.settings.defaultCredentials.nous='test-nous-token';
  fake.settings.profiles.get(writer).env.FAL_KEY='fal-test-key';
  assert.deepEqual(await readVideoBackend(connection(fake,writer)),{state:'found',active:null,options:[{name:'FAL',chatgpt:false}]});
  assert.deepEqual(await writeVideoBackend(connection(fake,writer),'FAL'),{state:'saved'});
  assert.equal(videoAt(fake,writer),'fal');
  assert.equal((await readVideoBackend(connection(fake,writer))).active,'FAL');
  assert.deepEqual(await writeVideoBackend(connection(fake,writer),'No such backend'),{state:'failed'});
  fake.settings.staleConfig=true;
  fake.settings.profiles.get(writer).env.OPENROUTER_API_KEY='or-test-key';
  assert.equal((await writeVideoBackend(connection(fake,writer),'OpenRouter')).state,'mismatch');
 } finally { await fake.close(); }
});

test('an Administrator reads and applies the Company\'s video backend to every Agent; an Agent that cannot use it is named, not written',async()=>{
 const fake=await engineServing(company);
 try {
  fake.settings.profiles.set(co,profile({},{FAL_KEY:'fal-test-key',OPENROUTER_API_KEY:'or-test-key'}));
  fake.settings.profiles.set(writer,profile({},{FAL_KEY:'fal-test-key'}));
  assert.deepEqual(await readCompanyVideo(session(),{company}),{state:'found',options:['FAL','OpenRouter'],
   agents:[{id:'a0',name:'Lead',value:null},{id:'a1',name:'Writer',value:null}]});
  // Nothing picked is an answer; a profile that gives none is said apart from it.
  const held=fake.settings.profiles.get(writer); fake.settings.profiles.delete(writer);
  assert.deepEqual((await readCompanyVideo(session(),{company})).agents,[{id:'a0',name:'Lead',value:null},{id:'a1',name:'Writer',value:null,unread:true}]);
  fake.settings.profiles.set(writer,held);
  const db=session();
  assert.deepEqual(await applyCompanySetting(db,{company,setting:'videoProvider',value:'FAL'}),{state:'applied',value:'FAL',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'}]});
  assert.deepEqual(logged(db).map(row=>[row.agent,row.setting,row.new_value]),[['a0','video_provider','FAL'],['a1','video_provider','FAL']]);
  const second=await applyCompanySetting(session(),{company,setting:'videoProvider',value:'OpenRouter'});
  assert.deepEqual(second.agents.map(row=>row.outcome),['written','missing']);
  assert.equal(videoAt(fake,co),'openrouter'); assert.equal(videoAt(fake,writer),'fal');
  assert.deepEqual((await readCompanyVideo(session(),{company})).agents.map(row=>row.value),['OpenRouter','FAL']);
  // A row the Engine does not offer, the Nous row, a Manager, a malformed value and no Engine write nothing.
  for(const value of ['DeepInfra','Nous Subscription']) assert.deepEqual(await applyCompanySetting(session(),{company,setting:'videoProvider',value}),{state:'notEnabled'},value);
  assert.deepEqual(await applyCompanySetting(session({owner:false}),{company,setting:'videoProvider',value:'FAL'}),{state:'notAllowed'});
  assert.deepEqual(await readCompanyVideo(session({owner:false}),{company}),{state:'notAllowed'});
  for(const value of ['',7,null,'FAL\nx']) assert.deepEqual(await applyCompanySetting(session(),{company,setting:'videoProvider',value}),{state:'invalid'},String(value));
  assert.deepEqual(await withNoEngine(company,()=>applyCompanySetting(session(),{company,setting:'videoProvider',value:'FAL'})),{state:'noEngine'});
 } finally { await fake.close(); }
});

test('a new Agent starts with the main Agent\'s video backend in the worker path',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.defaultCredentials['openai-codex']='test-codex-token'; fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.profiles.set(co,profile({video_gen:{provider:'fal'}}));
  assert.deepEqual(await provideAgent(connection(fake,co),{name:writer,instructions:'Write.',mainAgent:co}),{state:'provided'});
  assert.equal(videoAt(fake,writer),'fal');
 } finally { await fake.close(); }
});
