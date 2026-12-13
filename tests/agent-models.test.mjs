import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyEngine } from '../lib/engine/handle.mjs';
import { withDriver, engineServing } from './engine-records.mjs';
import { settingLog } from './setting-log.mjs';
import { readProfileModels, writeProfileModel, readModels } from '../lib/engine/models.mjs';
import { readConfig, readSavedConfig, readConfigSchema, readConfigDefaults, writeConfig } from '../lib/engine/config.mjs';
import { readSettings, writeSetting, readCompanyModels, changeCompanySetting, changeCompanySettings } from '../lib/engine-settings.mjs';
import { readCompanyKeys } from '../lib/provider-keys.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
// A profile's handle on the Company's Engine, as the settings reader and writer take it.
const profileOf=async(/** @type {string} */ profile)=>/** @type {any} */(await companyEngine(company))?.on(profile);
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'config':'config.read','saved':'config.readSaved','schema':'config.schema','defaults':'config.defaults','write':'config.write','profileModels':'models.ofProfiles','options':'models.read','writeModel':'models.write','voices':'speech.voices','speak':'speech.speak','read':'skills.read','learned':'skills.learned'};

// #29: each Agent's own model, written to its own Engine profile (ADR 0016, the profile is the Agent). gtmworks keeps none
// of it (#938): the Company's default model is applied to every Agent (tests/company-apply.test.mjs), no Agent follows it,
// and no choice is remembered; a model is never written through PUT /api/config, whose value for it is a dict
// (hermes_cli/web_routers/config_env.py 122-161, profiles.py 1056-1068).
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,critic]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000031'];
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const companyProfileName=companyProfile(company);
const own=id=>`ag-${hex(id)}`;
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const connection=(fake,profile)=>({...install(fake),profile});
const model=(provider,name)=>({provider,model:name});
const profileOn=(fake,name,{provider='auto',model='',config={}}={})=>fake.settings.profiles.set(name,{soul:'',provider,model,key:fake.settings.key,config,credentials:{},env:{OPENROUTER_API_KEY:'sk-or-v1-test-0123456789abcdef'}});
const seed=fake=>{
 for(const name of [space,companyProfileName,own(writer),own(critic)]) profileOn(fake,name);
 for(const name of [space,companyProfileName,own(writer)]) Object.assign(fake.settings.profiles.get(name),{provider:'openrouter',model:'openai/gpt-5.5'});
 Object.assign(fake.settings.profiles.get(own(critic)),{provider:'anthropic',model:'claude-opus-4-6'});
};
// The rows the database answers with (company_agent_models): the main Agent keeps the Company profile, which is still its
// own and choosable (#425, ADR 0016), the writer and the critic their own. The function still answers each Agent's old
// stored choice, which gtmworks no longer reads (#938): the critic's says another model than its profile holds.
const rows=()=>[
 {agent:lead,name:'Lead',profile:companyProfileName,own:true,choosable:true,model_choice:null},
 {agent:writer,name:'Writer',profile:own(writer),own:true,choosable:true,model_choice:null},
 {agent:critic,name:'Critic',profile:own(critic),own:true,choosable:true,model_choice:'openrouter/openai/gpt-5.5'},
];
function database({owner=true,rowsFor=rows(),refuse={}}={}) {
 const log=settingLog();
 const calls=[];
 const db={rpc:async(name,args)=>{
  calls.push({name,args});
  const logged=log.answer(name,args); if(logged) return logged;
  if(refuse[name]) return {data:null,error:{code:refuse[name],message:name}};
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfileName,profiles:[]}],error:null};
  if(name==='company_app_agents') return {data:rowsFor.filter(row=>row.agent!==lead),error:null};
  if(name==='company_agent_models') return {data:rowsFor,error:null};
  if(name==='company_key_profiles') return {data:[{profile:space,kind:'space',agent:null,name:null},
   ...rowsFor.filter(row=>row.choosable).map(row=>({profile:row.profile,kind:'agent',agent:row.agent,name:row.name}))],error:null};
  if(name==='settle_provider_key_holds') return {data:null,error:null};
  if(name==='company_key_unfinished_profiles') return {data:[],error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
 // No Provider is switched off (#619, provider_order).
 db.from=table=>({select:()=>({eq:async()=>table==='provider_order'?{data:[],error:null}:{data:null,error:{message:`unexpected ${table}`}}})});
 return {db,calls,log,logged:()=>log.args('log_engine_setting')};
}
const schema=(fake)=>{
 fake.settings.configDefaults={delegation:{model:'',provider:'',max_concurrent_children:10,reasoning_effort:'',max_spawn_depth:1}};
 fake.settings.configSchema={fields:{
  'delegation.model':{type:'string'},'delegation.provider':{type:'string'},
  'delegation.max_concurrent_children':{type:'number'},'delegation.max_spawn_depth':{type:'number'},
  'delegation.reasoning_effort':{type:'select',options:['','minimal','low','medium','high','xhigh','max','ultra']},
 },category_order:[]};
};
const driver=fake=>({
 config:target=>readConfig({...target,managementAddress:fake.managementAddress}),
 saved:target=>readSavedConfig({...target,managementAddress:fake.managementAddress}),
 schema:target=>readConfigSchema({...target,managementAddress:fake.managementAddress}),
 defaults:target=>readConfigDefaults({...target,managementAddress:fake.managementAddress}),
 write:(target,config)=>writeConfig({...target,managementAddress:fake.managementAddress},config),
 writeModel:(target,change)=>writeProfileModel({...target,managementAddress:fake.managementAddress},change),
 profileModels:(target,profiles)=>readProfileModels({...target,managementAddress:fake.managementAddress},profiles),
 options:target=>readModels({...target,managementAddress:fake.managementAddress}),
});
const requestsTo=(fake,pathPart)=>fake.settings.managementRequests.filter(request=>request.path.includes(pathPart));

test('the driver reads each profile\'s model from the Engine\'s profile list and writes one to that profile and reads it back', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake);
  const read=await readProfileModels(connection(fake,companyProfileName),[space,own(writer),own(critic),'ag-ffffffffffffffffffffffffffffffff']);
  assert.deepEqual(read,{state:'found',models:{
   [space]:model('openrouter','openai/gpt-5.5'),
   [own(writer)]:model('openrouter','openai/gpt-5.5'),
   [own(critic)]:model('anthropic','claude-opus-4-6'),
   'ag-ffffffffffffffffffffffffffffffff':null,
  }});
  for(const bad of ['Bad Name','',null,42]) assert.equal((await readProfileModels(connection(fake,companyProfileName),[bad])).state,'failed',String(bad));
  assert.equal((await readProfileModels({...connection(fake,companyProfileName),key:'wrong'},[space])).state,'refused');
  const written=await writeProfileModel(connection(fake,own(writer)),{profile:own(writer),provider:'openrouter',model:'anthropic/claude-opus-4.6'});
  assert.deepEqual(written,{state:'saved',provider:'openrouter',model:'anthropic/claude-opus-4.6'});
  assert.deepEqual(fake.settings.profiles.get(own(writer)),{...fake.settings.profiles.get(own(writer)),provider:'openrouter',model:'anthropic/claude-opus-4.6'});
  assert.deepEqual(requestsTo(fake,'/model').map(request=>request.path),['/api/profiles/'+own(writer)+'/model']);
  assert.deepEqual(requestsTo(fake,'/model')[0].body,{provider:'openrouter',model:'anthropic/claude-opus-4.6'});
  for(const bad of [{provider:'',model:'x'},{provider:'openrouter',model:''},{provider:42,model:'x'},null]) {
   assert.equal((await writeProfileModel(connection(fake,own(writer)),{profile:own(writer),...bad})).state,'failed');
  }
  assert.equal((await writeProfileModel(connection(fake,own(writer)),{profile:'Bad Name',provider:'openrouter',model:'x'})).state,'failed');
 } finally { await fake.close(); }
});

test('the model is not a config setting: a write there is refused, and the reader answers provider/model from the profile', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const read=await readSettings(await profileOf(own(critic)));
  assert.equal(read.state,'found');
  assert.equal(read.settings.find(setting=>setting.key==='model').value,'anthropic/claude-opus-4-6');
  assert.equal(read.settings.find(setting=>setting.key==='model').where,'profile');
  const before=requestsTo(fake,'/api/config').length;
  const refused=await writeSetting(await profileOf(own(critic)),{setting:'model',value:'openrouter/openai/gpt-5.5'});
  assert.deepEqual(refused,{state:'profileOnly'});
  assert.equal(requestsTo(fake,'/api/config').length,before,'the write never reaches PUT /api/config');
  assert.equal(requestsTo(fake,'/model').length,0);
 } finally { await fake.close(); }
});

test('a Company reads each Agent\'s model as its profile holds it, and each Agent\'s page the Engine\'s choices for its profile', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const {db,calls}=database();
  const read=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(db,{company,owner:true}));
  assert.deepEqual(Object.keys(read.models.default),['options'],'no Company model is read for Agents to follow');
  assert.deepEqual(read.models.default.options.map(option=>`${option.provider}/${option.model}`),['openrouter/anthropic/claude-opus-4.6','openrouter/openai/gpt-5.5']);
  // Each model is the one its profile holds, whatever the database's old stored choice says.
  assert.deepEqual(read.models.agents.map(agent=>({name:agent.name,model:agent.model,choosable:agent.choosable,choice:'choice' in agent})),[
   {name:'Lead',model:'openrouter/openai/gpt-5.5',choosable:true,choice:false},
   {name:'Writer',model:'openrouter/openai/gpt-5.5',choosable:true,choice:false},
   {name:'Critic',model:'anthropic/claude-opus-4-6',choosable:true,choice:false},
  ]);
  // #2997: the Company's screen reads no Agent's own choices; each Agent's picker reads them on its own (`agentModel`).
  assert.ok(read.models.agents.every(agent=>!('options' in agent)),'no Agent\'s own model list is read for the Company\'s screen');
  assert.ok(calls.some(call=>call.name==='company_agent_models'&&call.args.c===company));
  // The main Agent's `co-` profile is its own (#425): its Owner gets the choices that profile lists on its own read.
  const main=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(db,{company,agent:lead,owner:true}));
  assert.ok(main.models.agents[0].options.length>0);
  // One Agent's page asks the Engine for that Agent's choices only, never the shared space's (#661).
  const before=requestsTo(fake,'/api/model/options').length;
  const one=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(db,{company,agent:writer,owner:true}));
  assert.deepEqual(one.models.default.options,[]);
  assert.ok(one.models.agents[0].options.length>0);
  assert.equal(requestsTo(fake,'/api/model/options').length-before,1,'one Engine read of the model list, the Agent\'s own');
  // A member who is not the Owner gets the values and no choices to make.
  const member=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(database({owner:false}).db,{company,agent:writer,owner:false}));
  assert.deepEqual(member.models.agents.map(agent=>agent.options),[[]]);
  // Every Agent has sub-agents (#1055), so its sub-agent settings are read for each; the Engine's defaults show where the
  // profile states none.
  fake.settings.profiles.get(own(writer)).config={delegation:{max_concurrent_children:4,reasoning_effort:'high'}};
  const withSubagents=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(database().db,{company,owner:false}));
  const row=withSubagents.models.agents.find(agent=>agent.name==='Writer');
  assert.deepEqual(row.settings.filter(setting=>setting.key.startsWith('delegation.')).map(setting=>[setting.key,setting.value]),
   [['delegation.model',''],['delegation.provider',''],['delegation.max_concurrent_children',4],['delegation.reasoning_effort','high'],['delegation.max_spawn_depth',1]]);
  const leadSettings=withSubagents.models.agents.find(agent=>agent.name==='Lead').settings;
  assert.deepEqual(leadSettings.map(setting=>[setting.key,setting.default]),[['delegation.model',''],['delegation.provider',''],['delegation.max_concurrent_children',10],['delegation.reasoning_effort',''],['delegation.max_spawn_depth',1]]);
 } finally { await fake.close(); }
});

// #3020, #2997: an Owner's choices that could not be read (here the Company's shared space is not recorded, so which
// Providers serve a model is unknown) hide no fact a profile holds: each Agent's model, thinking level, sub-agent settings
// and Fallback are drawn as read, and only the pickers whose choices are unread say so (null).
test('an Owner whose model choices are unread still reads each Agent\'s model, thinking level, sub-agent settings and Fallback', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  fake.settings.profiles.get(own(writer)).config={agent:{reasoning_effort:'high'},delegation:{max_concurrent_children:4},fallback_model:{provider:'openrouter',model:'openai/gpt-5.5'}};
  const {db}=database({refuse:{company_key_profiles:'42501'}});
  const read=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(db,{company,owner:true}));
  assert.ok(read.models,'the part is read');
  assert.equal(read.models.default.options,null,'the Default\'s choices are unread, not none');
  const row=read.models.agents.find(agent=>agent.name==='Writer');
  assert.equal(row.model,'openrouter/openai/gpt-5.5');
  assert.equal(row.effort,'high');
  assert.equal(row.settings.find(setting=>setting.key==='delegation.max_concurrent_children').value,4,'the sub-agent limit');
  assert.ok(row.fallback,'the Fallback is read');
  // One Agent's page: its model, level and Fallback as read, and its own picker's choices unread.
  const one=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(db,{company,agent:writer,owner:true}));
  assert.equal(one.models.agents[0].options,null);
  assert.equal(one.models.agents[0].effort,'high');
  assert.equal(one.models.agents[0].model,'openrouter/openai/gpt-5.5');
 } finally { await fake.close(); }
});

// #938: the setting writer no longer writes a Company-wide model; the default model is applied to every Agent instead.
test('a Company-wide model is not a setting write: it writes nothing, and the shared space is never written', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const {db,logged}=database();
  const result=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,setting:'model',value:'openrouter/anthropic/claude-opus-4.6'}));
  assert.equal(result.state,'invalid');
  assert.deepEqual(requestsTo(fake,'/model'),[]);
  assert.deepEqual(logged(),[]);
 } finally { await fake.close(); }
});

test('one Agent\'s model is written to its own profile alone and logged, and nothing remembers it; there is no following the default', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const {db,calls,logged}=database();
  const marks=[]; const timing={mark:step=>marks.push(step)};
  const chosen=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'model',value:'openrouter/anthropic/claude-opus-4.6',timing}));
  assert.equal(chosen.state,'written',JSON.stringify(chosen));
  assert.deepEqual(requestsTo(fake,'/model').map(request=>request.path),['/api/profiles/'+own(writer)+'/model']);
  assert.deepEqual(calls.filter(call=>!['is_company_owner','company_engine_target','company_agent_models','company_key_profiles','company_key_unfinished_profiles','log_engine_setting','agent_setting_logged','mark_agent_setting_row'].includes(call.name)).map(call=>call.name),[],'no choice is remembered');
  assert.deepEqual(logged().map(row=>[row.agent,row.old_value,row.new_value]),[[writer,'openrouter/openai/gpt-5.5','openrouter/anthropic/claude-opus-4.6']]);
  // The answer names the model the profile now runs on, so the page shows it with no read of itself (#661).
  assert.equal(chosen.running,'openrouter/anthropic/claude-opus-4.6');
  // Each step of the save is marked for the agent_setting_saved line, in the order it ran.
  assert.deepEqual(marks,['queue','owner','reads','engineWrite','record']);
  // "Follows the default" is gone: no model is no value, and nothing is written.
  const follow=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'model',value:null}));
  assert.equal(follow.state,'invalid');
  assert.equal(requestsTo(fake,'/model').length,1);
  assert.equal(fake.settings.profiles.get(own(writer)).model,'anthropic/claude-opus-4.6');
  // The main Agent on the Company profile chooses its own as well (#425): written to `co-` and remembered as its choice.
  const main=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:lead,setting:'model',value:'openrouter/anthropic/claude-opus-4.6'}));
  assert.equal(main.state,'written',JSON.stringify(main));
  assert.equal(requestsTo(fake,'/model').at(-1).path,`/api/profiles/${companyProfileName}/model`);
  assert.equal(fake.settings.profiles.get(companyProfileName).model,'anthropic/claude-opus-4.6');
  // An Agent the worker is still moving holds a record but runs on the Company profile: it is not choosable either.
  const moving=rows(); moving[1]={...moving[1],own:false};
  const mid=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({rowsFor:moving}).db,{company,agent:writer,setting:'model',value:'openrouter/openai/gpt-5.5'}));
  assert.equal(mid.state,'shared');
 } finally { await fake.close(); }
});

// #1545: the Engine holds the model but its row failed; the same save again completes the row, once.
test('a model save whose log row failed is completed by the same save again, and a third writes no second row', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const {db,log,logged}=database();
  log.failWrite();
  const first=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'model',value:'openrouter/anthropic/claude-opus-4.6'}));
  assert.equal(first.state,'written');
  assert.equal(first.logged,false,'the page is told its row is missing');
  assert.equal(fake.settings.profiles.get(own(writer)).model,'anthropic/claude-opus-4.6','the Engine still holds the change');
  assert.deepEqual(logged(),[]);
  const second=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'model',value:'openrouter/anthropic/claude-opus-4.6'}));
  assert.equal(second.state,'written');
  assert.notEqual(second.logged,false);
  assert.deepEqual(logged().map(row=>[row.old_value,row.new_value]),[[null,'openrouter/anthropic/claude-opus-4.6']],
   'the same save again completes the one row, naming no value before it (none was logged)');
  const third=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'model',value:'openrouter/anthropic/claude-opus-4.6'}));
  assert.equal(third.state,'written');
  assert.equal(logged().length,1,'a third save writes none');
 } finally { await fake.close(); }
});

test('only the Owner changes a model, and a refused or unknown Agent changes nothing', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const refused=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({owner:false}).db,{company,setting:'model',value:'openrouter/openai/gpt-5.5'}));
  assert.deepEqual(refused,{state:'notAllowed'});
  const unknown=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database().db,{company,agent:'3a000000-0000-0000-0000-0000000000ff',setting:'model',value:'openrouter/openai/gpt-5.5'}));
  assert.equal(unknown.state,'agentUnknown');
  const bad=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database().db,{company,setting:'model',value:'no-slash'}));
  assert.equal(bad.state,'invalid');
  assert.equal(requestsTo(fake,'/model').length,0);
 } finally { await fake.close(); }
});

test('no key, its preview or a token reaches the models page payload or a log line', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  const secret='sk-or-v1-page-payload-never-0123456789abcdef';
  fake.settings.profiles.get(space).env={OPENROUTER_API_KEY:secret};
  for(const name of [companyProfileName,own(writer),own(critic)]) fake.settings.profiles.get(name).env={OPENROUTER_API_KEY:secret};
  const {db,logged}=database();
  const read=await withDriver(DRIVER,driver(fake),()=>readCompanyModels(db,{company,owner:true}));
  const keys=await readCompanyKeys(db,db,{company});
  const answer=JSON.stringify({models:read,keys});
  for(const value of [secret,`${secret.slice(0,4)}...${secret.slice(-4)}`,secret.slice(-6),'OPENROUTER_API_KEY']) assert.ok(!answer.includes(value),value);
  await withDriver(DRIVER,driver(fake),()=>applyCompanySetting(db,{company,setting:'defaultModel',value:'openrouter/anthropic/claude-opus-4.6'}));
  const loggedValues=JSON.stringify([...logged(),...requestsTo(fake,'/model').map(request=>request.body)]);
  for(const value of [secret,secret.slice(-6)]) assert.ok(!loggedValues.includes(value),value);
 } finally { await fake.close(); }
});

test('a sub-agent\'s model is one save of the provider and the bare model id the Engine reads apart', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  {
   const {db}=database();
   const before=fake.settings.managementRequests.length;
   const saved=await withDriver(DRIVER,driver(fake),()=>changeCompanySettings(db,{company,agent:writer,settings:{'delegation.provider':'openrouter','delegation.model':'anthropic/claude-opus-4.6'}}));
   assert.equal(saved.state,'written',JSON.stringify(saved));
   assert.deepEqual(fake.settings.profiles.get(own(writer)).config.delegation,{provider:'openrouter',model:'anthropic/claude-opus-4.6'},'the Engine gets the provider and the model id, never provider/model in one key');
   assert.deepEqual(fake.settings.managementRequests.slice(before).filter(request=>request.method==='PUT'&&request.path.includes('/api/config')).map(request=>request.body),[
    {config:{delegation:{provider:'openrouter',model:'anthropic/claude-opus-4.6'}}},
   ],'the pair is one config update');
   // Both values are checked before the one write: a bad second value sends nothing.
   const refused=await withDriver(DRIVER,driver(fake),()=>changeCompanySettings(db,{company,agent:writer,settings:{'delegation.provider':'anthropic','delegation.max_concurrent_children':'3'}}));
   assert.deepEqual(refused,{state:'invalid',problem:'type'});
   assert.equal(fake.settings.managementRequests.slice(before).filter(request=>request.method==='PUT').length,1,'no write follows a refused pair');
   // A write the Engine refuses leaves neither half of the pair stored.
   fake.settings.configWriteFail.add(own(writer));
   const failed=await withDriver(DRIVER,driver(fake),()=>changeCompanySettings(db,{company,agent:writer,settings:{'delegation.provider':'anthropic','delegation.model':'claude-opus-4-6'}}));
   assert.notEqual(failed.state,'written',JSON.stringify(failed));
   assert.deepEqual(fake.settings.profiles.get(own(writer)).config.delegation,{provider:'openrouter',model:'anthropic/claude-opus-4.6'},'neither key changed');
   fake.settings.configWriteFail.delete(own(writer));
   // A write the Engine accepts but does not apply is a mismatch, not a save.
   fake.settings.staleConfig=true;
   const stale=await withDriver(DRIVER,driver(fake),()=>changeCompanySettings(db,{company,agent:writer,settings:{'delegation.provider':'anthropic','delegation.model':'claude-opus-4-6'}}));
   assert.deepEqual(stale,{state:'mismatch',old:'openrouter'});
  }
 } finally { await fake.close(); }
});

// #436, #938: an apply of the default model reads every Agent's profile and then writes those that differ. One Agent's own
// model chosen while that apply waits on the Engine runs after it for the Company, so the Engine ends on that choice.
test('an Agent\'s own model chosen during an apply of the default model ends with the Engine holding that Agent\'s choice', async () => {
 const fake=await engineServing(company);
 try {
  seed(fake); schema(fake);
  // The Company's Claude subscription is a Provider of the Writer's Anthropic model (#620).
  fake.settings.defaultCredentials.anthropic='test-only-claude-oauth';
  const {db}=database();
  // Settled once the Agent's own choice has ended; made before the Company-wide write starts, so the hold below waits on it.
  let agentFinished=()=>{};
  const agentEnded=new Promise(resolve=>{ agentFinished=resolve; });
  let released=null;
  // The apply's Engine writes wait until the Agent's own choice has finished, or a while when that choice waits on the
  // apply itself.
  const held={...driver(fake),writeModel:async(target,change)=>{
   released??=Promise.race([agentEnded,new Promise(resolve=>setTimeout(resolve,300))]);
   await released;
   return driver(fake).writeModel(target,change);
  }};
  const companyDefault=withDriver(DRIVER,held,()=>applyCompanySetting(db,{company,setting:'defaultModel',value:'openrouter/openai/gpt-5.4'}));
  // The Agent's choice starts once the apply has read what every Agent holds.
  while(!released) await new Promise(resolve=>setTimeout(resolve,5));
  const agentDone=withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'model',value:'anthropic/claude-opus-4-6'})).finally(agentFinished);
  const [wide,chosen]=await Promise.all([companyDefault,agentDone]);
  assert.equal(wide.state,'applied',JSON.stringify(wide));
  assert.equal(chosen.state,'written',JSON.stringify(chosen));
  const engine=fake.settings.profiles.get(own(writer));
  assert.deepEqual([engine.provider,engine.model],['anthropic','claude-opus-4-6'],'the Engine holds the Writer\'s own choice');
  assert.equal(fake.settings.profiles.get(own(critic)).model,'openai/gpt-5.4','the Critic took the default');
  assert.equal(fake.settings.profiles.get(space).model,'openai/gpt-5.5','the shared space is never written');
 } finally { await fake.close(); }
});
