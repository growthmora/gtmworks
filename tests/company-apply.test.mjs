import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';

// Spec #935, #937: a Company-wide setting is applied, not stored. An Administrator applies the Fallback model and it is
// written into every Agent profile of the Company through the Engine handle and read back; each profile's outcome is
// answered (written, unchanged, refused, unreachable), each Agent written is one Activity log row, and nothing else is
// written to the database. The Engine is the fake; the database is the Administrator's session, a stub that answers the
// reads and keeps every call.
const company='10000000-0000-0000-0000-00000000a937';
const hex=company.replaceAll('-','');
const co=`co-${hex}`;
const writer='ag-0000000000000000000000000000a001'; const ads='ag-0000000000000000000000000000a002'; const notes='ag-0000000000000000000000000000a003';
const sonnet={provider:'anthropic',model:'claude-sonnet-4-6'};
const gpt={provider:'openai-codex',model:'gpt-5.5'};
const agents=[{agent:'a0',name:'Lead',profile:co,main:true},{agent:'a1',name:'Writer',profile:writer},{agent:'a2',name:'Ads',profile:ads},{agent:'a3',name:'Notes',profile:notes}];

/** The Administrator's session (owner false: a Manager's). Every rpc is kept in `asked`. */
function session({owner=true,listed=agents}={}) {
 const asked=[];
 return {asked,
  from:name=>{ asked.push({from:name}); throw new Error(`the apply reads no table: ${name}`); },
  rpc:async(name,args)=>{
   asked.push({name,args});
   if(name==='is_company_owner') return {data:owner,error:null};
   if(name==='company_app_agents') return listed?{data:listed,error:null}:{data:null,error:{code:'XX000'}};
   if(name==='company_engine_target') return {data:[{profile:co,profiles:listed?.map(row=>row.profile)??[]}],error:null};
   if(name==='log_engine_setting') return {data:null,error:null};
   return {data:null,error:{code:'P0001',message:`unexpected ${name}`}};
  }};
}
// Every model of the Company's Providers is offered; the Fallback model takes any of them (#620 until its own ticket).
const offered=async()=>({entries:[{id:'sub-anthropic',provider:'anthropic',models:['claude-sonnet-4-6']},{id:'sub-codex',provider:'openai-codex',models:['gpt-5.5']}]});
const profileOf=chain=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:null,config:{fallback_providers:chain},credentials:{}});
async function serving(chains) {
 const fake=await engineServing(company);
 for(const [profile,chain] of Object.entries(chains)) fake.settings.profiles.set(profile,profileOf(chain));
 return fake;
}
const chainAt=(fake,profile)=>fake.settings.profiles.get(profile)?.config?.fallback_providers;
const logged=db=>db.asked.filter(call=>call.name==='log_engine_setting').map(call=>call.args);
const writes=db=>db.asked.filter(call=>call.from||!['is_company_owner','company_app_agents','company_engine_target','log_engine_setting'].includes(call.name));
const apply=(db,value)=>applyCompanySetting(db,{company,setting:'fallbackModel',value,access:offered});

test('the Fallback model is written into every Agent profile and read back, and each Agent written is one Activity row', async () => {
 const fake=await serving({[co]:[],[writer]:[],[ads]:[gpt],[notes]:[]});
 try {
  const db=session();
  const answer=await apply(db,'anthropic/claude-sonnet-4-6');
  assert.deepEqual(answer,{state:'applied',value:'anthropic/claude-sonnet-4-6',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'},{agent:'a2',name:'Ads',outcome:'written'},{agent:'a3',name:'Notes',outcome:'written'}]});
  for(const profile of [co,writer,ads,notes]) assert.deepEqual(chainAt(fake,profile),[sonnet],profile);
  assert.deepEqual(logged(db),[
   {c:company,agent:'a0',setting:'fallback_model',old_value:null,new_value:'anthropic/claude-sonnet-4-6'},
   {c:company,agent:'a1',setting:'fallback_model',old_value:null,new_value:'anthropic/claude-sonnet-4-6'},
   {c:company,agent:'a2',setting:'fallback_model',old_value:'openai-codex/gpt-5.5',new_value:'anthropic/claude-sonnet-4-6'},
   {c:company,agent:'a3',setting:'fallback_model',old_value:null,new_value:'anthropic/claude-sonnet-4-6'}]);
  assert.deepEqual(writes(db),[],'nothing is written to the database but the log rows');
  // A second apply writes only what differs: one Agent changed straight in the Engine is written over, the others are unchanged.
  fake.settings.profiles.get(ads).config.fallback_providers=[gpt];
  const again=session();
  const second=await apply(again,'anthropic/claude-sonnet-4-6');
  assert.deepEqual(second.agents.map(row=>row.outcome),['unchanged','unchanged','written','unchanged']);
  assert.deepEqual(chainAt(fake,ads),[sonnet]);
  assert.deepEqual(logged(again).map(row=>row.agent),['a2']);
  // None empties every chain.
  const none=await apply(session(),null);
  assert.equal(none.state,'applied');
  for(const profile of [co,writer,ads,notes]) assert.deepEqual(chainAt(fake,profile),[],profile);
 } finally { await fake.close(); }
});

test('a profile the Engine refuses or does not answer for is named, and the others are still written', async () => {
 const fake=await serving({[co]:[],[writer]:[],[ads]:[],[notes]:[]});
 try {
  fake.settings.profileStatus.set(writer,403);
  fake.settings.profileStatus.set(ads,503);
  fake.settings.configWriteFail.add(notes);
  const db=session();
  const answer=await apply(db,'anthropic/claude-sonnet-4-6');
  assert.deepEqual(answer.agents,[{agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'refused'},
   {agent:'a2',name:'Ads',outcome:'unreachable'},{agent:'a3',name:'Notes',outcome:'unreachable'}]);
  assert.deepEqual(chainAt(fake,co),[sonnet]);
  assert.deepEqual(logged(db).map(row=>row.agent),['a0'],'only an Agent written is logged');
  // A person applies again once the Engine answers, and only those left behind are written.
  fake.settings.profileStatus.clear(); fake.settings.configWriteFail.clear();
  const again=await apply(session(),'anthropic/claude-sonnet-4-6');
  assert.deepEqual(again.agents.map(row=>row.outcome),['unchanged','written','written','written']);
 } finally { await fake.close(); }
});

test('two Agents on one profile are written once and each is logged; nothing else is ever touched', async () => {
 const fake=await serving({[co]:[],[writer]:[]});
 try {
  const db=session({listed:[{agent:'a0',name:'Lead',profile:co},{agent:'a1',name:'Writer',profile:writer},{agent:'a9',name:'Moving',profile:writer}]});
  const answer=await apply(db,'openai-codex/gpt-5.5');
  assert.deepEqual(answer.agents.map(row=>row.outcome),['written','written','written']);
  assert.deepEqual(logged(db).map(row=>row.agent),['a0','a1','a9']);
  assert.equal(fake.settings.managementRequests.filter(request=>request.method==='PUT'&&String(request.path).startsWith('/api/config')&&String(request.path).includes(writer)).length,1);
  // An Agent with no profile to ask is named as not reached, never left out.
  const lost=await apply(session({listed:[{agent:'a0',name:'Lead',profile:co},{agent:'a8',name:'Lost',profile:null}]}),'openai-codex/gpt-5.5');
  assert.deepEqual(lost.agents,[{agent:'a0',name:'Lead',outcome:'unchanged'},{agent:'a8',name:'Lost',outcome:'unreachable'}]);
 } finally { await fake.close(); }
});

// #3204: an Undo writes back only to the Agents its apply changed, and only where each still holds what the apply wrote.
// An Agent changed alone since keeps its change and is named as changed; an Agent made since is never reached.
test('a Company-wide Undo writes back only to the Agents its apply changed, and one changed since keeps its value', async () => {
 const fake=await serving({[co]:[],[writer]:[],[ads]:[],[notes]:[gpt]});
 try {
  const first=await apply(session(),'anthropic/claude-sonnet-4-6');
  assert.deepEqual(first.agents.map(row=>row.outcome),['written','written','written','written']);
  // Notes held another value: an Undo of a Company that held two values is not offered, so it is left out of this one's
  // writes as the page would leave it (only the Agents the apply wrote over one value are sent).
  const written=first.agents.filter(row=>row.agent!=='a3').map(row=>row.agent);
  // Ads is changed alone since the apply, and an Agent is made since.
  fake.settings.profiles.get(ads).config.fallback_providers=[gpt];
  const made='ag-0000000000000000000000000000a004';
  fake.settings.profiles.set(made,profileOf([sonnet]));
  const db=session({listed:[...agents,{agent:'a4',name:'New',profile:made}]});
  const undone=await applyCompanySetting(db,{company,setting:'fallbackModel',value:null,access:offered,undo:{agents:written,holds:'anthropic/claude-sonnet-4-6'}});
  assert.deepEqual(undone,{state:'applied',value:null,agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'},{agent:'a2',name:'Ads',outcome:'changed'}]});
  assert.deepEqual(chainAt(fake,co),[]); assert.deepEqual(chainAt(fake,writer),[]);
  assert.deepEqual(chainAt(fake,ads),[gpt],'the Agent changed since keeps its change');
  assert.deepEqual(chainAt(fake,notes),[sonnet],'an Agent the apply did not change is not undone');
  assert.deepEqual(chainAt(fake,made),[sonnet],'an Agent made since is never reached');
  assert.deepEqual(logged(db).map(row=>row.agent),['a0','a1']);
  // An Agent made since on the profile of an Agent the apply wrote: the Undo leaves that profile, so neither changes.
  const again=await apply(session(),'anthropic/claude-sonnet-4-6');
  const wroteNow=again.agents.filter(row=>row.outcome==='written').map(row=>row.agent);
  const sharing=session({listed:[...agents,{agent:'a5',name:'Sharing',profile:writer}]});
  const kept=await applyCompanySetting(sharing,{company,setting:'fallbackModel',value:null,access:offered,undo:{agents:wroteNow,holds:'anthropic/claude-sonnet-4-6'}});
  assert.equal(kept.agents.find(row=>row.agent==='a1')?.outcome,'changed');
  assert.deepEqual(chainAt(fake,writer),[sonnet],'a profile an Agent outside the Undo shares is not written');
  assert.ok(!logged(sharing).some(row=>row.agent==='a1'||row.agent==='a5'));
  // An Undo whose Agents or held value are not of the shape is refused, writing nothing.
  for(const undo of [{agents:'a0',holds:null},{agents:[7],holds:null},{agents:['a0'],holds:'claude-sonnet-4-6'},{agents:['a0']}]) {
   const refused=session();
   assert.deepEqual(await applyCompanySetting(refused,{company,setting:'fallbackModel',value:null,access:offered,undo}),{state:'invalid'},JSON.stringify(undo));
   assert.deepEqual(logged(refused),[]);
  }
 } finally { await fake.close(); }
});

test('a Manager, a malformed value, a model no Provider offers, no Engine and an unread Agent list write nothing', async () => {
 const fake=await serving({[co]:[]});
 try {
  const cases=[
   ['a Manager',session({owner:false}),'anthropic/claude-sonnet-4-6',{state:'notAllowed'}],
   ['a malformed value',session(),'claude-sonnet-4-6',{state:'invalid'}],
   ['not a value',session(),7,{state:'invalid'}],
   ['a model no Provider offers',session(),'openrouter/x',{state:'notEnabled'}],
   ['an unread Agent list',session({listed:null}),null,{state:'failed'}]];
  for(const [why,db,value,answer] of cases) {
   assert.deepEqual(await apply(db,value),answer,why);
   assert.deepEqual(logged(db),[],why);
   assert.deepEqual(chainAt(fake,co),[],why);
  }
  assert.deepEqual(await applyCompanySetting(session(),{company,setting:'somethingElse',value:null,access:offered}),{state:'unknown'});
  assert.deepEqual(await withNoEngine(company,()=>apply(session(),null)),{state:'noEngine'});
 } finally { await fake.close(); }
});

// #938: the default model is applied through the same module, and no Agent follows the Company. The learning mode was
// too until every Agent learned by itself (#1483): its refusal is in tests/company-learning.test.mjs.
// The Company's shared space is never written: an Agent's value is its own profile's alone.
const space=`cs-${hex}`;
const modelAt=(fake,profile)=>{ const found=fake.settings.profiles.get(profile); return found?`${found.provider}/${found.model}`:null; };
const touched=(fake,profile)=>fake.settings.managementRequests.filter(request=>['PUT','POST'].includes(request.method)&&(String(request.path).includes(`profile=${profile}`)||String(request.path).includes(`/${profile}/`)||request.body?.profile===profile));

test('the default model is written into every Agent profile, never the shared space, and each Agent written is one model row', async () => {
 const fake=await serving({[co]:[],[writer]:[],[ads]:[],[notes]:[]});
 fake.settings.profiles.set(space,profileOf([]));
 fake.settings.profiles.get(ads).provider='anthropic'; fake.settings.profiles.get(ads).model='claude-sonnet-4-6';
 try {
  const db=session();
  const answer=await applyCompanySetting(db,{company,setting:'defaultModel',value:'anthropic/claude-sonnet-4-6',access:offered});
  assert.deepEqual(answer,{state:'applied',value:'anthropic/claude-sonnet-4-6',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'},{agent:'a2',name:'Ads',outcome:'unchanged'},{agent:'a3',name:'Notes',outcome:'written'}]});
  for(const profile of [co,writer,ads,notes]) assert.equal(modelAt(fake,profile),'anthropic/claude-sonnet-4-6',profile);
  assert.equal(modelAt(fake,space),'openai-codex/gpt-5.5','the shared space keeps no Company value for Agents to follow');
  assert.deepEqual(touched(fake,space),[]);
  assert.deepEqual(logged(db).map(row=>[row.agent,row.setting,row.old_value,row.new_value]),[
   ['a0','model','openai-codex/gpt-5.5','anthropic/claude-sonnet-4-6'],['a1','model','openai-codex/gpt-5.5','anthropic/claude-sonnet-4-6'],['a3','model','openai-codex/gpt-5.5','anthropic/claude-sonnet-4-6']]);
  assert.deepEqual(writes(db),[],'no stored choice is read or written');
  // An Agent set alone to another model keeps it until the next apply writes over it.
  fake.settings.profiles.get(writer).provider='openai-codex'; fake.settings.profiles.get(writer).model='gpt-5.5';
  const again=await applyCompanySetting(session(),{company,setting:'defaultModel',value:'anthropic/claude-sonnet-4-6',access:offered});
  assert.deepEqual(again.agents.map(row=>row.outcome),['unchanged','written','unchanged','unchanged']);
  assert.equal(modelAt(fake,writer),'anthropic/claude-sonnet-4-6');
  // A default model is always a model: None, a malformed value and one no Provider offers are refused before any write.
  for(const [value,state] of [[null,'invalid'],['gpt-5.5','invalid'],['openrouter/x','notEnabled']]) {
   const refused=session();
   assert.deepEqual(await applyCompanySetting(refused,{company,setting:'defaultModel',value,access:offered}),{state},String(value));
   assert.deepEqual(logged(refused),[]);
  }
  assert.deepEqual(await applyCompanySetting(session({owner:false}),{company,setting:'defaultModel',value:'anthropic/claude-sonnet-4-6',access:offered}),{state:'notAllowed'});
 } finally { await fake.close(); }
});

// #1213 (ADR 0036 item 8): a setting an Agent's Advanced settings tab may change is applied to every Agent through the
// same module, by its Engine key: checked once against the Engine's description before any profile is written, written
// into each profile with the one write path and read back, never into the shared space, and each Agent written is one
// Activity log row under the key with the value before and after. A refused family and a held key are refused before the
// Engine is asked; nothing about the value is written to the database but the log rows.
const describedFields={
 'display.skin':{type:'string',description:'Display → Skin',category:'display'},
 'compression.threshold':{type:'number',description:'Compression → Threshold',category:'compression'},
 'display.show_reasoning':{type:'boolean',description:'Display → Show Reasoning',category:'display'},
 'agent.service_tier':{type:'select',description:'Fast mode',category:'agent',options:['','normal','fast']},
 'fallback_providers':{type:'list',description:'Fallback Providers',category:'general'},
 'bot_desktop.auto_start':{type:'boolean',description:'Bot Desktop → Auto Start',category:'bot_desktop'},
 'auxiliary.vision.api_key':{type:'string',description:'Auxiliary → Vision → Api Key',category:'auxiliary'},
};
const displayProfile=skin=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:null,config:{display:{skin},compression:{threshold:0.5},agent:{service_tier:''}},credentials:{}});
const skinAt=(fake,profile)=>fake.settings.profiles.get(profile)?.config?.display?.skin;
const advanced=(db,key,value)=>applyCompanySetting(db,{company,setting:'advanced',key,value});

test('a setting of the Advanced settings tab is written into every Agent profile, read back, never the shared space, and logged per Agent (#1213)', async () => {
 const fake=await engineServing(company);
 fake.settings.configSchema={fields:describedFields,category_order:[]};
 for(const [profile,skin] of [[co,'default'],[writer,'slate'],[ads,'default'],[notes,'ember'],[space,'default']]) fake.settings.profiles.set(profile,displayProfile(skin));
 try {
  const db=session();
  const answer=await advanced(db,'display.skin','slate');
  assert.deepEqual(answer,{state:'applied',value:'slate',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'unchanged'},{agent:'a2',name:'Ads',outcome:'written'},{agent:'a3',name:'Notes',outcome:'written'}]});
  for(const profile of [co,writer,ads,notes]) assert.equal(skinAt(fake,profile),'slate',profile);
  assert.equal(skinAt(fake,space),'default','the shared space keeps no Company value');
  assert.deepEqual(touched(fake,space),[]);
  assert.deepEqual(logged(db).map(row=>[row.agent,row.setting,row.old_value,row.new_value]),[
   ['a0','display.skin','default','slate'],['a2','display.skin','default','slate'],['a3','display.skin','ember','slate']],
   'one row per Agent reached, with the value before and after');
  assert.deepEqual(writes(db),[],'nothing about the value is stored');
  // A number, a yes/no and a choice each reach every Agent.
  for(const [key,value,read] of [['compression.threshold',0.8,config=>config.compression.threshold],['display.show_reasoning',true,config=>config.display.show_reasoning],['agent.service_tier','fast',config=>config.agent.service_tier]]) {
   const each=await advanced(session(),key,value);
   assert.equal(each.state,'applied',key);
   for(const profile of [co,writer,ads,notes]) assert.equal(read(fake.settings.profiles.get(profile).config),value,`${key} on ${profile}`);
  }
 } finally { await fake.close(); }
});

test('an Agent whose write is not kept is named and the others hold the value; a refused value, family or held key writes nothing (#1213)', async () => {
 const fake=await engineServing(company);
 fake.settings.configSchema={fields:describedFields,category_order:[]};
 for(const profile of [co,writer,ads,notes]) fake.settings.profiles.set(profile,displayProfile('default'));
 try {
  fake.settings.configWriteFail.add(writer);
  fake.settings.profileStatus.set(ads,403);
  const db=session();
  const answer=await advanced(db,'display.skin','ember');
  assert.deepEqual(answer.agents,[{agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'unreachable'},
   {agent:'a2',name:'Ads',outcome:'refused'},{agent:'a3',name:'Notes',outcome:'written'}]);
  assert.deepEqual([co,writer,ads,notes].map(profile=>skinAt(fake,profile)),['ember','default','default','ember']);
  assert.deepEqual(logged(db).map(row=>row.agent),['a0','a3'],'only an Agent written is logged');
  fake.settings.configWriteFail.clear(); fake.settings.profileStatus.clear();
  // A write the Engine answers and does not keep is refused for that Agent, and is not logged.
  fake.settings.staleConfig=true;
  const dropped=session();
  assert.deepEqual((await advanced(dropped,'display.skin','slate')).agents.map(row=>row.outcome),['refused','refused','refused','refused']);
  assert.deepEqual(logged(dropped),[]);
  fake.settings.staleConfig=false;
  const puts=()=>fake.settings.managementRequests.filter(request=>request.method==='PUT').length;
  const before=puts();
  const cases=[
   ['a refused family','auxiliary.vision.api_key','sk-x',{state:'notAllowed'}],
   ['a held key','bot_desktop.auto_start',false,{state:'held'}],
   ['a wrong type','compression.threshold','many',{state:'invalid',problem:'type'}],
   ['a value outside the choices','agent.service_tier','warp',{state:'invalid',problem:'choice'}],
   ['a list','fallback_providers','x',{state:'invalid',problem:'shape'}],
   ['a key the Engine does not describe','nowhere.at_all','x',{state:'unknown'}],
   ['the model, which has its own apply','model','custom/x',{state:'unknown'}],
   ['not a value','display.skin',{a:1},{state:'invalid'}],
   ['no key','',  'x',{state:'unknown'}]];
  for(const [why,key,value,refusal] of cases) {
   const refused=session();
   assert.deepEqual(await advanced(refused,key,value),refusal,why);
   assert.deepEqual(logged(refused),[],why);
  }
  assert.equal(puts(),before,'no refused apply reached the Engine');
  // A refused family and a held key are refused before even the Administrator check or the Engine are asked.
  const early=session();
  await advanced(early,'bot_desktop.auto_start',false);
  assert.deepEqual(early.asked,[]);
  // A Member who is not an Administrator changes nothing.
  const member=session({owner:false});
  assert.deepEqual(await advanced(member,'display.skin','slate'),{state:'notAllowed'});
  assert.deepEqual(logged(member),[]);
  assert.equal(puts(),before);
 } finally { await fake.close(); }
});
