import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { readWebSearch, writeWebSearch } from '../lib/engine/web-search.mjs';
import { readCompanyWebSearch } from '../lib/web-search.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// The Tools and safety slice of #3707 (design-reference-layout/app/settings-engine.js "Web search uses"): what every Agent
// searches the web with. The Engine's own picker route says which search backends a profile can use now and which one a
// search resolves to; an Administrator applies one to every Agent's profile, each Agent written is one Activity log row,
// and gtmworks keeps none of it. The backends are the Engine's own keys and row names, never a list gtmworks keeps.
const company='10000000-0000-0000-0000-000000003707';
const co=companyProfile(company);
const writer='ag-000000000000000000000000000a3707';
const agents=[{agent:'a0',name:'Lead',profile:co,main:true},{agent:'a1',name:'Writer',profile:writer}];
const connection=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile});
const profile=(config={},env={})=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config,credentials:{},env});
const searchAt=(fake,name)=>fake.settings.profiles.get(name)?.config?.web?.search_backend??null;
const keyless=[{key:'exa',name:'Exa · Free (keyless)',row:'Exa · Free (keyless)'},{key:'keenable',name:'Keenable · Free (keyless)',row:'Keenable · Free (keyless)'}];

test('the Engine names the search backend a search resolves to and only the backends it can use now',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(writer,profile());
  // Keyless rows are ready; a row without its key, DuckDuckGo before its install and the Nous row are never offered.
  assert.deepEqual(await readWebSearch(connection(fake,writer)),{state:'found',active:'keenable',options:keyless});
  fake.settings.profiles.get(writer).env.TAVILY_API_KEY='tvly-test-key';
  fake.settings.profiles.get(writer).env.EXA_API_KEY='exa-test-key';
  const read=await readWebSearch(connection(fake,writer));
  assert.deepEqual(read.options?.map(option=>option.key),['exa','keenable','tavily'],'a backend with two ready rows is offered once');
  // The pick writes the backend as the profile's search backend, through a ready row of it, and the read-back resolves to it.
  assert.deepEqual(await writeWebSearch(connection(fake,writer),'tavily'),{state:'saved'});
  assert.equal(searchAt(fake,writer),'tavily');
  assert.equal(fake.settings.profiles.get(writer).config.web.backend,undefined,'the extract backend is left as it was');
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method==='PUT').at(-1).body,{provider:'Tavily',capability:'search'});
  assert.deepEqual(await writeWebSearch(connection(fake,writer),'ddgs'),{state:'refused'},'a backend not ready now is not written');
  assert.deepEqual(await writeWebSearch(connection(fake,writer),'firecrawl'),{state:'refused'},'the Nous row is never written');
  assert.deepEqual(await writeWebSearch(connection(fake,writer),'Not a key'),{state:'failed'});
  fake.settings.staleConfig=true;
  assert.equal((await writeWebSearch(connection(fake,writer),'exa')).state,'mismatch','the read-back is the answer, never the 200 alone');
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
   if(name==='log_engine_setting'||name==='mark_agent_setting_row') return {data:null,error:null};
   return {data:null,error:{code:'P0001',message:`unexpected ${name}`}};
  }};
}
const logged=db=>db.asked.filter(call=>call.name==='log_engine_setting').map(call=>call.args);

test('an Administrator applies the Company\'s web search to every Agent and reads what each searches with',async()=>{
 const fake=await engineServing(company);
 try {
  for(const name of [co,writer]) fake.settings.profiles.set(name,profile());
  const db=session();
  assert.deepEqual(await readCompanyWebSearch(db,{company}),{state:'found',options:keyless.map(({key,name})=>({key,name})),
   agents:[{id:'a0',name:'Lead',value:'keenable'},{id:'a1',name:'Writer',value:'keenable'}]});
  const answer=await applyCompanySetting(db,{company,setting:'webSearch',value:'exa'});
  assert.deepEqual(answer,{state:'applied',value:'exa',agents:[{agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'}]});
  assert.deepEqual([searchAt(fake,co),searchAt(fake,writer)],['exa','exa']);
  assert.deepEqual(logged(db),[
   {c:company,agent:'a0',setting:'web_search',old_value:'keenable',new_value:'exa'},
   {c:company,agent:'a1',setting:'web_search',old_value:'keenable',new_value:'exa'}]);
  // A second apply writes only what differs; a backend the Engine does not offer, a Manager, a bad value and no Engine write nothing.
  fake.settings.profiles.get(writer).config.web={search_backend:'keenable'};
  const again=session();
  assert.deepEqual((await applyCompanySetting(again,{company,setting:'webSearch',value:'exa'})).agents.map(row=>row.outcome),['unchanged','written']);
  assert.deepEqual(logged(again).map(row=>row.agent),['a1']);
  assert.deepEqual(await applyCompanySetting(session(),{company,setting:'webSearch',value:'tavily'}),{state:'notEnabled'});
  assert.deepEqual(await applyCompanySetting(session({owner:false}),{company,setting:'webSearch',value:'exa'}),{state:'notAllowed'});
  assert.deepEqual(await readCompanyWebSearch(session({owner:false}),{company}),{state:'notAllowed'});
  for(const value of ['', 'Exa · Free', 7, null]) assert.deepEqual(await applyCompanySetting(session(),{company,setting:'webSearch',value}),{state:'invalid'},String(value));
  assert.deepEqual(await withNoEngine(company,()=>applyCompanySetting(session(),{company,setting:'webSearch',value:'exa'})),{state:'noEngine'});
 } finally { await fake.close(); }
});
