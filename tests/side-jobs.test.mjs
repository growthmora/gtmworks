import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { readCompanyModels } from '../lib/engine-settings.mjs';
import { provideAgent } from '../lib/engine/agents.mjs';
import { sideJobsOf, sideJobValue } from '../lib/side-jobs.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #1262 (spec #1126, part 3 item 5; vault decisions 0099 and 0101): an Administrator chooses the models Hermes uses for its
// side jobs (a Conversation's title, summaries, reading a picture, …) on the Company's Models screen. The side jobs are the
// ones the Engine's own description of settings publishes, each a provider and a model under `auxiliary.<job>`
// (docs/engine-probes/settings-schema.md, section 5); gtmworks keeps no list of them. A choice is applied to every Agent's
// profile through the one write path and read back, each Agent written is logged per key, and nothing is stored.
const company='10000000-0000-0000-0000-000000001262';
const co=companyProfile(company);
const space=`cs-${company.replaceAll('-','')}`;
const writer='ag-000000000000000000000000000a1262'; const ads='ag-000000000000000000000000000b1262';
const agents=[{agent:'a0',name:'Lead',profile:co,main:true},{agent:'a1',name:'Writer',profile:writer},{agent:'a2',name:'Ads',profile:ads}];

// The side jobs' part of the pinned Engine's description, as it publishes them (S1, section 5): a provider, a model, an
// address and a key for each, and other settings of a side job beside them.
const aux=(job,words)=>Object.fromEntries(['Provider','Model','Base Url','Api Key','Timeout'].map(part=>[`auxiliary.${job}.${part.toLowerCase().replace(' ','_')}`,
 {type:part==='Timeout'?'number':'string',description:`Auxiliary → ${words} → ${part}`,category:'auxiliary'}]));
const describedFields={
 'model':{type:'string',description:'Default model (e.g. anthropic/claude-sonnet-4.6)',category:'general'},
 'auxiliary.transient_retries':{type:'number',description:'Auxiliary → Transient Retries',category:'auxiliary'},
 'auxiliary.openrouter_model':{type:'string',description:'Auxiliary → Openrouter Model',category:'auxiliary'},
 ...aux('vision','Vision'),...aux('title_generation','Title Generation'),...aux('compression','Compression'),
 'auxiliary.title_generation.enabled':{type:'boolean',description:'Auxiliary → Title Generation → Enabled',category:'auxiliary'},
 // A block with a model and no provider is no side job a person can route.
 'auxiliary.half_job.model':{type:'string',description:'Auxiliary → Half Job → Model',category:'auxiliary'},
};
const defaults=jobs=>({auxiliary:Object.fromEntries(jobs.map(job=>[job,{provider:'auto',model:'',base_url:'',api_key:'',timeout:30}]))});
const profileWith=(auxiliary={})=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:null,config:{auxiliary},credentials:{}});
const routeAt=(fake,profile,job)=>{ const block=fake.settings.profiles.get(profile)?.config?.auxiliary?.[job]; return block?{provider:block.provider,model:block.model}:null; };
const offered=async()=>({entries:[{id:'sub-anthropic',provider:'anthropic',models:['claude-haiku-4-5','claude-sonnet-4-6']},{id:'sub-codex',provider:'openai-codex',models:['gpt-5.5']}]});

/** The Administrator's session (owner false: a Member who is not one). Every rpc is kept in `asked`. */
function session({owner=true}={}) {
 const asked=[];
 return {asked,
  from:name=>{ asked.push({from:name}); throw new Error(`the apply reads no table: ${name}`); },
  rpc:async(name,args)=>{
   asked.push({name,args});
   if(name==='is_company_owner') return {data:owner,error:null};
   if(name==='company_app_agents') return {data:agents,error:null};
   if(name==='company_engine_target') return {data:[{profile:co,profiles:agents.map(row=>row.profile)}],error:null};
   if(name==='log_engine_setting') return {data:null,error:null};
   return {data:null,error:{code:'P0001',message:`unexpected ${name}`}};
  }};
}
const logged=db=>db.asked.filter(call=>call.name==='log_engine_setting').map(call=>[call.args.agent,call.args.setting,call.args.old_value,call.args.new_value]);
const writes=db=>db.asked.filter(call=>call.from||!['is_company_owner','company_app_agents','company_engine_target','log_engine_setting'].includes(call.name));
const apply=(db,job,value)=>applyCompanySetting(db,{company,setting:'sideJob',key:job,value,access:offered});

async function serving(jobs=['vision','title_generation','compression']) {
 const fake=await engineServing(company);
 fake.settings.configSchema={fields:describedFields,category_order:[]};
 fake.settings.configDefaults=defaults(jobs);
 for(const profile of [co,writer,ads,space]) fake.settings.profiles.set(profile,profileWith());
 return fake;
}

test('the side jobs are the ones the Engine describes, each named as the Engine describes it, a made-up one too', () => {
 assert.deepEqual(sideJobsOf({fields:describedFields}),[{job:'vision',name:'Vision'},{job:'title_generation',name:'Title Generation'},{job:'compression',name:'Compression'}]);
 // A side job the Engine adds later is listed with no change here, in the description's own order.
 const later={...describedFields,...aux('made_up_job','Made Up Job')};
 assert.deepEqual(sideJobsOf({fields:later}).map(found=>found.job),['vision','title_generation','compression','made_up_job']);
 assert.equal(sideJobsOf({fields:later}).at(-1).name,'Made Up Job');
 // A description in another shape still names the job by its key; nothing described lists nothing.
 assert.deepEqual(sideJobsOf({fields:{'auxiliary.odd.provider':{type:'string'},'auxiliary.odd.model':{type:'string',description:''}}}),[{job:'odd',name:'odd'}]);
 for(const none of [null,{},{fields:null},{fields:{'model':{type:'string'}}}]) assert.deepEqual(sideJobsOf(none),[]);
 // A side job's value is its provider and model, or none when the Engine chooses (provider auto, no model).
 assert.equal(sideJobValue({auxiliary:{vision:{provider:'auto',model:''}}},'vision'),null);
 assert.equal(sideJobValue({},'vision'),null);
 assert.equal(sideJobValue({auxiliary:{vision:{provider:'anthropic',model:'claude-haiku-4-5'}}},'vision'),'anthropic/claude-haiku-4-5');
 assert.equal(sideJobValue({auxiliary:{vision:{provider:'auto',model:'gpt-5.5'}}},'vision'),'auto/gpt-5.5');
});

test('an Administrator picks a model for a side job: every Agent\'s profile holds it, read back, and each change is logged with its value before and after', async () => {
 const fake=await serving();
 try {
  fake.settings.profiles.set(ads,profileWith({vision:{provider:'openai-codex',model:'gpt-5.5'}}));
  const db=session();
  const answer=await apply(db,'vision','anthropic/claude-haiku-4-5');
  assert.deepEqual(answer,{state:'applied',value:'anthropic/claude-haiku-4-5',agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'},{agent:'a2',name:'Ads',outcome:'written'}]});
  for(const profile of [co,writer,ads]) assert.deepEqual(routeAt(fake,profile,'vision'),{provider:'anthropic',model:'claude-haiku-4-5'},profile);
  assert.equal(routeAt(fake,space,'vision'),null,'the shared space keeps no Company value');
  assert.deepEqual(logged(db),[
   ['a0','auxiliary.vision.provider','auto','anthropic'],['a0','auxiliary.vision.model','','claude-haiku-4-5'],
   ['a1','auxiliary.vision.provider','auto','anthropic'],['a1','auxiliary.vision.model','','claude-haiku-4-5'],
   ['a2','auxiliary.vision.provider','openai-codex','anthropic'],['a2','auxiliary.vision.model','gpt-5.5','claude-haiku-4-5']]);
  assert.deepEqual(writes(db),[],'nothing about the choice is stored');
  // One side job's choice leaves every other side job as the Engine has it: never written.
  for(const profile of [co,writer,ads]) assert.deepEqual(Object.keys(fake.settings.profiles.get(profile).config.auxiliary),['vision'],profile);
  // Applied again, an Agent that holds it is unchanged and only what differs is written; the model alone differs here.
  fake.settings.profiles.get(writer).config.auxiliary.vision.model='claude-sonnet-4-6';
  const again=session();
  assert.deepEqual((await apply(again,'vision','anthropic/claude-haiku-4-5')).agents.map(row=>row.outcome),['unchanged','written','unchanged']);
  assert.deepEqual(logged(again),[['a1','auxiliary.vision.model','claude-sonnet-4-6','claude-haiku-4-5']]);
  // Left to the Engine again: the Engine's own "auto" and no model, read back, and logged.
  const engine=session();
  assert.deepEqual((await apply(engine,'vision',null)).agents.map(row=>row.outcome),['written','written','written']);
  for(const profile of [co,writer,ads]) assert.deepEqual(routeAt(fake,profile,'vision'),{provider:'auto',model:''},profile);
  assert.deepEqual(logged(engine).slice(0,2),[['a0','auxiliary.vision.provider','anthropic','auto'],['a0','auxiliary.vision.model','claude-haiku-4-5','']]);
  // A side job the Engine already chooses for is not written by leaving it to the Engine.
  const puts=fake.settings.managementRequests.filter(request=>request.method==='PUT').length;
  assert.deepEqual((await apply(session(),'title_generation',null)).agents.map(row=>row.outcome),['unchanged','unchanged','unchanged']);
  assert.equal(fake.settings.managementRequests.filter(request=>request.method==='PUT').length,puts);
 } finally { await fake.close(); }
});

test('a side job only the Engine\'s description names is applied with no change in gtmworks', async () => {
 const fake=await serving(['vision','title_generation','compression','made_up_job']);
 fake.settings.configSchema={fields:{...describedFields,...aux('made_up_job','Made Up Job')},category_order:[]};
 try {
  const answer=await apply(session(),'made_up_job','openai-codex/gpt-5.5');
  assert.equal(answer.state,'applied');
  for(const profile of [co,writer,ads]) assert.deepEqual(routeAt(fake,profile,'made_up_job'),{provider:'openai-codex',model:'gpt-5.5'},profile);
 } finally { await fake.close(); }
});

test('an Agent whose write is not kept is named, and the others hold the choice', async () => {
 const fake=await serving();
 try {
  fake.settings.configWriteFail.add(writer);
  fake.settings.profileStatus.set(ads,403);
  const db=session();
  const answer=await apply(db,'title_generation','openai-codex/gpt-5.5');
  assert.deepEqual(answer.agents,[{agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'unreachable'},{agent:'a2',name:'Ads',outcome:'refused'}]);
  assert.deepEqual(logged(db).map(row=>row[0]),['a0','a0'],'only an Agent written is logged');
  fake.settings.configWriteFail.clear(); fake.settings.profileStatus.clear();
  // An Engine that answers the write and keeps the old value: refused for each, and nothing logged.
  fake.settings.staleConfig=true;
  const dropped=session();
  assert.deepEqual((await apply(dropped,'compression','openai-codex/gpt-5.5')).agents.map(row=>row.outcome),['refused','refused','refused']);
  assert.deepEqual(logged(dropped),[]);
 } finally { await fake.close(); }
});

test('a Member who is not an Administrator, a model the Company cannot use, a side job the Engine does not describe, its key or address and a malformed value write nothing', async () => {
 const fake=await serving();
 try {
  const puts=()=>fake.settings.managementRequests.filter(request=>request.method==='PUT').length;
  const before=puts();
  const cases=[
   ['a Member who is not an Administrator','vision','anthropic/claude-haiku-4-5',{state:'notAllowed'},{owner:false}],
   ['a model no Provider of the Company offers','vision','anthropic/claude-opus-9',{state:'notEnabled'}],
   ['a side job the Engine does not describe','dreaming','anthropic/claude-haiku-4-5',{state:'unknown'}],
   ['a block with no provider','half_job','anthropic/claude-haiku-4-5',{state:'unknown'}],
   ['a side job\'s address, named as a job','vision.base_url','anthropic/claude-haiku-4-5',{state:'unknown'}],
   ['a side job\'s key, named as a job','vision.api_key','x/y',{state:'unknown'}],
   ['no side job','','anthropic/claude-haiku-4-5',{state:'unknown'}],
   ['not provider/model','vision','claude-haiku-4-5',{state:'invalid'}],
   ['not a value','vision',7,{state:'invalid'}]];
  for(const [why,job,value,refusal,options] of cases) {
   const db=session(options);
   assert.deepEqual(await apply(db,job,value),refusal,why);
   assert.deepEqual(logged(db),[],why);
  }
  assert.equal(puts(),before,'no refused choice reached the Engine');
  // The Advanced settings tab's apply, by its Engine key, refuses a side job's key and address too.
  for(const key of ['auxiliary.vision.base_url','auxiliary.vision.api_key']) {
   assert.deepEqual(await applyCompanySetting(session(),{company,setting:'advanced',key,value:'http://elsewhere.example/v1'}),{state:'notAllowed'},key);
  }
  assert.equal(puts(),before);
 } finally { await fake.close(); }
});

test('the Company\'s models read carries the side jobs the Engine describes and what each Agent\'s profile holds for them', async () => {
 const fake=await serving();
 try {
  fake.settings.profiles.set(writer,profileWith({vision:{provider:'anthropic',model:'claude-haiku-4-5'}}));
  const rows=agents.map(row=>({agent:row.agent,name:row.name,profile:row.profile,own:true,choosable:true}));
  const db={rpc:async(name)=>{
   if(name==='company_engine_target') return {data:[{profile:co,profiles:rows.map(row=>row.profile)}],error:null};
   if(name==='company_agent_models') return {data:rows,error:null};
   return {data:null,error:{message:`unexpected ${name}`}};
  }};
  const read=(await readCompanyModels(db,{company,owner:false})).models;
  assert.deepEqual(read.sideJobs,{jobs:[{job:'vision',name:'Vision'},{job:'title_generation',name:'Title Generation'},{job:'compression',name:'Compression'}]});
  assert.deepEqual(read.agents.map(agent=>agent.sideJobs),[
   {vision:null,title_generation:null,compression:null},{vision:'anthropic/claude-haiku-4-5',title_generation:null,compression:null},{vision:null,title_generation:null,compression:null}]);
  // A profile that cannot be read now holds no known value; one Agent's page asks for none of it.
  fake.settings.profileStatus.set(ads,403);
  assert.equal((await readCompanyModels(db,{company,owner:false})).models.agents[2].sideJobs,null);
  fake.settings.profileStatus.clear();
  assert.equal('sideJobs' in (await readCompanyModels(db,{company,agent:'a0',owner:false})).models,false);
 } finally { await fake.close(); }
});

test('a side job whose chosen model was refused is read with the model that did the work, and a read that failed hides nothing (#5481)', async () => {
 const fake=await serving();
 try {
  fake.settings.profiles.set(writer,profileWith({compression:{provider:'anthropic',model:'claude-opus-5-6'}}));
  fake.settings.sideJobRefusals.set(writer,[{job:'compression',provider:'anthropic',model:'claude-opus-5-6',served:'gpt-5.5'},{job:'vision'}]);
  const rows=agents.map(row=>({agent:row.agent,name:row.name,profile:row.profile,own:true,choosable:true}));
  const db={rpc:async(name)=>name==='company_engine_target'?{data:[{profile:co,profiles:rows.map(row=>row.profile)}],error:null}
   :name==='company_agent_models'?{data:rows,error:null}:{data:null,error:{message:`unexpected ${name}`}}};
  const refused=async()=>(await readCompanyModels(db,{company,owner:false})).models.agents.map(agent=>[agent.sideJobsRefused,agent.sideJobs.compression]);
  assert.deepEqual(await refused(),[[{},null],[{compression:'gpt-5.5'},'anthropic/claude-opus-5-6'],[{},null]]);
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['GET /side-job-refusals']};
  assert.deepEqual(await refused(),[[{},null],[{},'anthropic/claude-opus-5-6'],[{},null]],'an install whose plugin is older says of none that it was refused');
  assert.equal('sideJobsRefused' in (await readCompanyModels(db,{company,agent:'a1',owner:false})).models.agents[0],false);
 } finally { await fake.close(); }
});

test('a new Agent starts with the main Agent\'s side-job models in the worker path, never its key or address', async () => {
 const fake=await fakeHermes();
 try {
  fake.settings.defaultCredentials['openai-codex']='test-codex-token'; fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.profiles.set(co,profileWith({vision:{provider:'anthropic',model:'claude-haiku-4-5',base_url:'http://elsewhere.example/v1',api_key:'sk-test-only'},
   title_generation:{provider:'auto',model:''},compression:{timeout:300}}));
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:co};
  assert.deepEqual(await provideAgent(connection,{name:writer,instructions:'Write.',mainAgent:co}),{state:'provided'});
  const held=fake.settings.profiles.get(writer).config.auxiliary;
  assert.deepEqual(held.vision,{provider:'anthropic',model:'claude-haiku-4-5'});
  assert.deepEqual(held.title_generation,{provider:'auto',model:''});
  assert.equal(held.compression,undefined,'a side job with no model of its own is left to the Engine');
  // #5481: summing up long Conversations is one of them: an Agent made once the Company chose its model holds that model.
  Object.assign(fake.settings.profiles.get(co).config.auxiliary.compression,{provider:'anthropic',model:'claude-opus-5-6'});
  assert.deepEqual(await provideAgent(connection,{name:ads,instructions:'Advertise.',mainAgent:co}),{state:'provided'});
  assert.deepEqual(fake.settings.profiles.get(ads).config.auxiliary.compression,{provider:'anthropic',model:'claude-opus-5-6'},'never the main Agent\'s other settings of it');
  // The plugin's own creation path is tests/plugin-side-jobs.test.mjs, and is exercised on the pinned Engine (docs/engine-probes/settings-schema.md, section 5).
 } finally { await fake.close(); }
});
