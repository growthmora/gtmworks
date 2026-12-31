import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyEngine } from '../lib/engine/handle.mjs';
import { withDriver, engineServing } from './engine-records.mjs';
import { settingLog } from './setting-log.mjs';
import { engineName } from './ui-words.mjs';
import { readFileSync } from 'node:fs';
import { readConfig, readSavedConfig, readConfigSchema, readConfigDefaults, writeConfig } from '../lib/engine/config.mjs';
import { engineSettings, engineOwnsSetting, settingsSchemaProblems, readSettings, writeSetting, writeSettings, readAgentSettings, changeCompanySetting } from '../lib/engine-settings.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';
// A profile's handle on the Company's Engine, as the settings reader and writer take it.
const profileOf=async(/** @type {string} */ profile)=>/** @type {any} */(await companyEngine(company))?.on(profile);
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'config':'config.read','saved':'config.readSaved','schema':'config.schema','defaults':'config.defaults','write':'config.write','profileModels':'models.ofProfiles','options':'models.read','writeModel':'models.write','voices':'speech.voices','speak':'speech.speak','read':'skills.read','learned':'skills.learned'};

// The one list of Engine settings gtmworks reads and writes (#125, ADR 0016), pinned to the Engine release in the install
// (ADR 0010). The fixture is picked from that release's own schema and defaults, so a setting the Engine does not have,
// or one whose type changed, fails here rather than in a screen.
const fixture=JSON.parse(readFileSync(new URL('./engine-schema.json',import.meta.url),'utf8'));
const en=appMessages;
const company='10000000-0000-0000-0000-000000000001';
const other='10000000-0000-0000-0000-000000000002';
const [lead,writer,helper]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000041'];
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const spaceOther=`cs-${hex(other)}`;
const agentProfile=id=>`ag-${hex(id)}`;
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const setup=fake=>{ fake.settings.configDefaults=fixture.defaults; fake.settings.configSchema={fields:fixture.schema,category_order:[]}; };
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
const rows=[
 {agent:lead,name:'Lead',connection:'f1000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:writer,name:'Writer',connection:'f1000000-0000-0000-0000-000000000021',profile:agentProfile(writer),main:false,own:true},
 {agent:helper,name:'Helper',connection:'f1000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:false,own:false},
 {agent:'3a000000-0000-0000-0000-000000000051',name:'Other Lead',connection:'f1000000-0000-0000-0000-000000000031',profile:companyProfile(other),main:true,own:true},
 {agent:'3a000000-0000-0000-0000-000000000061',name:'Other Writer',connection:'f1000000-0000-0000-0000-000000000041',profile:agentProfile('3a000000-0000-0000-0000-000000000061'),main:false,own:true},
];
const rowsByCompany={[company]:rows.filter(row=>[lead,writer,helper].includes(row.agent)),[other]:rows.filter(row=>![lead,writer,helper].includes(row.agent))};
function database({agents=rowsByCompany,owner=true,logFails=false}={}) {
 const log=settingLog(); if(logFails) log.failWrite(99);
 const db={rpc:async(name,args)=>{
  const logged=log.answer(name,args); if(logged) return logged;
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c),profiles:[]}],error:null};
  if(name==='company_app_agents') return {data:agents[args.c]||[],error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
 return {db,log,logged:()=>log.args('log_engine_setting')};
}
// The service reaches the fake through these, as it reaches the bundled Engine's listener in the app.
const driver=fake=>({
 config:target=>readConfig({...target,managementAddress:fake.managementAddress}),
 saved:target=>readSavedConfig({...target,managementAddress:fake.managementAddress}),
 schema:target=>readConfigSchema({...target,managementAddress:fake.managementAddress}),
 defaults:target=>readConfigDefaults({...target,managementAddress:fake.managementAddress}),
 write:(target,config)=>writeConfig({...target,managementAddress:fake.managementAddress},config),
});
const requestsOf=(fake,method)=>fake.settings.managementRequests.filter(request=>request.method===method);

test('every listed setting is in the pinned Engine schema, or names the source line that has it', () => {
 assert.equal(engineSettings.length,30,'the ticket\'s list, #1470\'s two keys of the Engine\'s stale-session sweep and #3912\'s interval that gates it, #3707\'s three of how its memory works, six of an Agent\'s approval policy and safety and five of its context and cost, and not the two write approvals the managed configuration holds (#1483)');
 assert.deepEqual(settingsSchemaProblems(engineSettings,{fields:fixture.schema},fixture.defaults),[],'the list and the pinned fixture agree');
 const keys=engineSettings.map(entry=>entry.key);
 assert.equal(new Set(keys).size,keys.length,'no setting is listed twice');
 for(const entry of engineSettings) {
  assert.ok(['profile','install'].includes(entry.where),`${entry.key} says where it is held`);
  assert.ok(typeof entry.label==='string'&&entry.label,`${entry.key} names its label`);
  assert.equal(engineOwnsSetting(entry.key),false,`${entry.key} is not a key gtmworks owns`);
  const field=fixture.schema[entry.key];
  if(field) {
   assert.equal(entry.type,field.type,`${entry.key} keeps the Engine's type`);
   assert.deepEqual(at(fixture.defaults,entry.key),entry.default===undefined?at(fixture.defaults,entry.key):entry.default,`${entry.key} keeps the Engine's default`);
   if(field.type==='select'&&Array.isArray(field.options)) assert.ok(entry.choices===undefined||field.options.every(choice=>entry.choices.includes(choice)),`${entry.key} takes only Engine choices`);
   continue;
  }
  // Two settings the Engine reads but its schema does not carry: the list says so and names the source that decides them.
  assert.ok(typeof entry.source==='string'&&entry.source,`${entry.key} names the source line the schema lacks`);
  assert.notEqual(entry.default,undefined,`${entry.key} states its default`);
 }
 const reasoning=engineSettings.find(entry=>entry.key==='agent.reasoning_effort');
 assert.deepEqual(reasoning.choices,[fixture.source.reasoning.off,...fixture.source.reasoning.choices],'reasoning effort is off plus the Engine\'s own choices');
 assert.equal(reasoning.default,fixture.source.reasoning.absent,'an absent reasoning effort reads as medium');
 assert.equal(reasoning.source,fixture.source.reasoning.file);
 const speed=engineSettings.find(entry=>entry.key==='tts.speed');
 assert.equal(speed.type,'number');
 assert.equal(speed.default,fixture.source.ttsSpeed.absent,'an absent speed is the Engine\'s 1');
 assert.equal(speed.source,fixture.source.ttsSpeed.file);
 for(const key of ['agent.disabled_toolsets','platform_toolsets','platform_toolsets.api_server','skills.external_dirs','skills.create_dir','mcp_servers','mcp_servers.klaviyo','auth.token','approvals.timeout','approvals.unattended_mode','security.allow_private_urls','terminal.timeout','gateway.host','model.api_key','delegation.base_url',
  // #1211: the Engine dashboard's own sign-in, which an Agent's Advanced settings never draw.
  'dashboard.basic_auth.password_hash','dashboard.basic_auth.username','dashboard.oauth.client_id','dashboard.session_token_auth.enabled','dashboard.drain_auth.scope',
  // #1262: a side job's key and address, whichever side job, one the Engine adds later too.
  'auxiliary.vision.api_key','auxiliary.vision.base_url','auxiliary.title_generation.base_url','auxiliary.made_up_job.base_url','auxiliary.made_up_job.api_key']) {
  assert.equal(engineOwnsSetting(key),true,`${key} is gtmworks's`);
 }
 for(const key of ['memory.write_approval','skills.write_approval','delegation.max_concurrent_children','dashboard.theme',
  // #1262: a side job's model and provider are settings; only its key and address are not.
  'auxiliary.vision.model','auxiliary.vision.provider','auxiliary.made_up_job.model','auxiliary.stream_only_base_urls']) assert.equal(engineOwnsSetting(key),false,`${key} is a setting, not an approval key`);
});

test('every listed setting has its label in the catalogue, without the Engine\'s name or a config key', () => {
 for(const entry of engineSettings) {
  for(const [language,catalogue] of [['en',en]]) {
   const label=catalogue[entry.label];
   assert.ok(typeof label==='string'&&label,`${entry.key} has an ${language} label`);
   assert.doesNotMatch(label,engineName,`${entry.key}'s ${language} label names no engine`);
   if(entry.key.includes('.')) assert.ok(!label.includes(entry.key),`${entry.key}'s ${language} label holds no config key`);
   assert.ok(!/(^|[\s“"«(])[a-z]+_[a-z_]+/.test(label),`${entry.key}'s ${language} label holds no key fragment`);
  }
 }
 assert.ok(en.settingUnknown,'a setting this version no longer lists still has a word');
});

test('a profile reads back each listed setting with its type, choices, default, value, limits and place', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer),{delegation:{model:'openai/gpt-5.5',max_concurrent_children:3,reasoning_effort:'high',api_key:'sk-test-only-should-never-leave'},memory:{memory_enabled:false,memory_char_limit:3000},skills:{write_approval:true},display:{personality:'Warm'},timezone:'Africa/Cairo',stt:{language:'ar'},tts:{speed:1.5}});
  // The model is the profile's own, not the config's dict: the profile list answers provider/model (#29).
  Object.assign(fake.settings.profiles.get(agentProfile(writer)),{provider:'openrouter',model:'anthropic/claude-opus-4.6'});
  const read=await readSettings(await profileOf(agentProfile(writer)));
  assert.equal(read.state,'found',JSON.stringify(read));
  const setting=key=>read.settings.find(found=>found.key===key);
  assert.deepEqual(
   (({where,type,default:fallback,value,limits,label})=>({where,type,default:fallback,value,limits,label}))(setting('delegation.max_concurrent_children')),
   {where:'profile',type:'number',default:10,value:3,limits:{min:1,integer:true,source:'agent/subagents/config.py 102-115'},label:'settingSubagentLimit'});
  assert.equal(setting('model').value,'openrouter/anthropic/claude-opus-4.6');
  assert.equal(setting('delegation.model').value,'openai/gpt-5.5');
  assert.equal(setting('delegation.reasoning_effort').value,'high');
  assert.deepEqual(setting('delegation.reasoning_effort').choices,fixture.schema['delegation.reasoning_effort'].options);
  assert.equal(setting('memory.memory_enabled').value,false);
  assert.equal(setting('memory.memory_char_limit').value,3000);
  assert.equal(read.settings.some(entry=>entry.key.endsWith('write_approval')),false,'no write approval is listed, even one the profile holds (#1483)');
  assert.equal(setting('display.personality').value,'Warm');
  assert.equal(setting('timezone').value,'Africa/Cairo');
  assert.equal(setting('stt.language').value,'ar');
  assert.equal(setting('agent.reasoning_effort').value,'medium','the Engine has no value, so the page shows its medium');
  assert.deepEqual(setting('agent.reasoning_effort').choices,['none','minimal','low','medium','high','xhigh','max','ultra']);
  assert.equal(setting('tts.speed').value,1.5);
  assert.equal(setting('tts.speed').default,1);
  assert.equal(JSON.stringify(read).includes('sk-test-only-should-never-leave'),false,'no API key value leaves the reader');
  assert.equal(fake.settings.managementRequests.some(request=>request.path.includes('api_key')),false,'no route reads a key by name');

  // A setting held for the whole install is read from the root profile and marked so, and a listed key ending api_key is
  // dropped rather than returned.
  fake.settings.defaultConfig={model:'install-model'};
  const install=await readSettings(await profileOf(agentProfile(writer)),{root:await profileOf('default'),list:[{key:'model',where:'install',type:'string',label:'settingModel'},
   {key:'delegation.api_key',where:'profile',type:'string',label:'settingUnknown'}]});
  assert.deepEqual(install.settings.map(found=>({key:found.key,where:found.where,value:found.value})),[{key:'model',where:'install',value:'install-model'}]);
 } finally { await fake.close(); }
});

test('a write checks type, choices and limits first, sends only its own keys, and counts only a matching read-back', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer));
  const connectionAt=await profileOf(agentProfile(writer));
  const saved=await writeSetting(connectionAt,{setting:'delegation.max_concurrent_children',value:3});
  assert.equal(saved.state,'saved',JSON.stringify(saved));
  assert.deepEqual(saved.old,10);
  const put=requestsOf(fake,'PUT').at(-1);
  assert.equal(put.path,`/api/config?profile=${agentProfile(writer)}`);
  assert.deepEqual(put.body,{config:{delegation:{max_concurrent_children:3}}},'a write states only its own key');
  assert.equal(fake.settings.profiles.get(agentProfile(writer)).config.delegation.max_concurrent_children,3);
  assert.equal((await writeSetting(connectionAt,{setting:'agent.reasoning_effort',value:'low'})).state,'saved','a setting outside the schema is written too');
  assert.deepEqual(requestsOf(fake,'PUT').at(-1).body,{config:{agent:{reasoning_effort:'low'}}});
  assert.equal((await writeSetting(connectionAt,{setting:'tts.speed',value:1.5})).state,'saved');
  // Each kind of bad value is refused before a write is sent.
  const before=requestsOf(fake,'PUT').length;
  const bad=[['delegation.max_concurrent_children','3','type'],['delegation.max_concurrent_children',0,'limit'],['delegation.max_concurrent_children',2.5,'type'],
   ['delegation.reasoning_effort','loud','choice'],['memory.memory_enabled','yes','type'],['timezone','Not/AZone','choice']];
  for(const [setting,value,problem] of bad) assert.deepEqual(await writeSetting(connectionAt,{setting,value}),{state:'invalid',problem},`${setting} ${String(value)}`);
  assert.equal(requestsOf(fake,'PUT').length,before,'no bad value reached the Engine');
  assert.deepEqual(await writeSetting(connectionAt,{setting:'delegation.base_url',value:'http://elsewhere'}),{state:'owned'});
  assert.deepEqual(await writeSetting(connectionAt,{setting:'not.a.setting',value:1}),{state:'unknown'});
  assert.deepEqual(await writeSetting(connectionAt,{setting:'model',value:'x',list:[{key:'model',where:'install',type:'string',label:'settingModel'}]}),{state:'installOnly'});
  assert.equal(requestsOf(fake,'PUT').length,before,'an unlisted, owned or install key never reaches the Engine');
  fake.settings.staleConfig=true;
  assert.deepEqual(await writeSetting(connectionAt,{setting:'delegation.max_spawn_depth',value:2}),{state:'mismatch',old:1});
 } finally { await fake.close(); }
});

test('no Settings write reaches the terminal or the approvals: they are the work sandbox\'s, refused before the Engine is asked', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer));
  const before=requestsOf(fake,'PUT').length;
  // #393: where a command runs and whether an Agent's code needs a person are gtmworks's own, pinned by the module and the
  // Engine's managed scope. A Settings write naming one is refused before the Engine is asked.
  for(const setting of ['terminal.backend','terminal.cwd','terminal.ssh_host','approvals.unattended_mode']) {
   assert.equal(engineOwnsSetting(setting),true,setting);
   assert.deepEqual(await writeSetting(await profileOf(agentProfile(writer)),{setting,value:'local'}),{state:'owned'},setting);
   const {db}=database();
   assert.deepEqual(await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,setting,value:'local'})),{state:'notAllowed'},setting);
  }
  assert.equal(requestsOf(fake,'PUT').length,before,'nothing reached the Engine');
 } finally { await fake.close(); }
});

test('a Company-wide write reaches every Agent profile and the shared space, names each Agent, and touches no other Company', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,space); profileOn(fake,spaceOther);
  fake.settings.configWriteFail=new Set([agentProfile(writer)]);
  const {db,logged}=database();
  const read=await withDriver(DRIVER,driver(fake),()=>readAgentSettings(db,{company,agent:lead}));
  assert.deepEqual(read.agents.map(agent=>[agent.id,agent.settings.length]),[[lead,engineSettings.length]],'the service reads one Agent\'s profile');
  const before=requestsOf(fake,'PUT').length;
  const changed=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,setting:'memory.memory_char_limit',value:2400}));
  assert.equal(changed.state,'written',JSON.stringify(changed));
  assert.deepEqual(changed.agents,[
   {agent:lead,name:'Lead',written:true},
   {agent:writer,name:'Writer',written:false},
   {agent:helper,name:'Helper',written:true},
  ],'the answer names each Agent and whether the write reached it');
  assert.equal(changed.space,true,'the shared space takes the same value');
  assert.equal(fake.settings.profiles.get(companyProfile(company)).config.memory.memory_char_limit,2400);
  assert.equal(fake.settings.profiles.get(space).config.memory.memory_char_limit,2400);
  assert.equal(fake.settings.profiles.get(agentProfile(writer)).config.memory?.memory_char_limit,undefined,'the failing profile keeps its value');
  for(const untouched of [companyProfile(other),agentProfile('3a000000-0000-0000-0000-000000000061'),spaceOther])
   assert.equal(fake.settings.profiles.get(untouched).config.memory?.memory_char_limit,undefined,`${untouched} is another Company's`);
  const paths=requestsOf(fake,'PUT').slice(before).map(request=>request.path);
  assert.equal(paths.some(path=>path.includes(companyProfile(other))||path.includes(agentProfile('3a000000-0000-0000-0000-000000000061'))||path.includes(spaceOther)),false,'no request names another Company');
  assert.deepEqual(logged().map(entry=>[entry.agent,entry.setting,entry.old_value,entry.new_value]),[
   [lead,'memory.memory_char_limit',2200,2400],
   [helper,'memory.memory_char_limit',2200,2400],
  ],'one log row per changed Agent, with the setting and both values');
  // A per-Agent write is refused for an Agent sharing another Agent's profile, before the Engine is asked.
  const refused=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:helper,setting:'memory.memory_char_limit',value:2600}));
  assert.deepEqual(refused.state,'shared');
  assert.equal(requestsOf(fake,'PUT').length,paths.length+before,'no Engine write is sent');
  // A person below Owner changes nothing, before the Engine is asked.
  const denied=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({owner:false}).db,{company,setting:'memory.memory_char_limit',value:2600}));
  assert.deepEqual(denied.state,'notAllowed');
 } finally { await fake.close(); }
});

test('a change the Engine holds is not called logged when its log row fails, one Agent or the whole Company', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,space);
  const one=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({logFails:true}).db,{company,agent:writer,setting:'memory.memory_char_limit',value:2400}));
  assert.equal(one.state,'written',JSON.stringify(one));
  assert.equal(one.logged,false,'the per-Agent path says the row is missing, as the Company-wide path does');
  assert.equal(fake.settings.profiles.get(agentProfile(writer)).config.memory.memory_char_limit,2400,'the Engine still holds the change');
  const all=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({logFails:true}).db,{company,setting:'memory.memory_char_limit',value:2600}));
  assert.equal(all.state,'written',JSON.stringify(all));
  assert.equal(all.logged,false);
 } finally { await fake.close(); }
});

// #1545: the Engine holds a listed setting but its row failed; the same save again completes the row, once.
test('a setting save whose log row failed is completed by the same save again, and a third writes no second row', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer));
  const {db,log,logged}=database();
  log.failWrite();
  const first=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'memory.memory_char_limit',value:2400}));
  assert.equal(first.state,'written');
  assert.equal(first.logged,false,'the page is told its row is missing');
  assert.equal(fake.settings.profiles.get(agentProfile(writer)).config.memory.memory_char_limit,2400,'the Engine still holds the change');
  assert.deepEqual(logged(),[]);
  const second=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'memory.memory_char_limit',value:2400}));
  assert.equal(second.state,'written');
  assert.notEqual(second.logged,false);
  assert.deepEqual(logged().map(row=>[row.old_value,row.new_value]),[[null,2400]],
   'the same save again completes the one row, naming no value before it (none was logged)');
  const third=await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent:writer,setting:'memory.memory_char_limit',value:2400}));
  assert.equal(third.state,'written');
  assert.equal(logged().length,1,'a third save writes none');
 } finally { await fake.close(); }
});

test('a Company-wide write sends every profile\'s write before the first one answers, so the change waits on one write, not on each in turn (#417)', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,space);
  const {db}=database();
  const base=driver(fake);
  const profiles=new Set(rowsByCompany[company].map(row=>row.profile)).size+1;
  // Every write waits at one gate that opens when all of them have arrived; writes sent one after another would leave
  // only the first there, so the gate also opens after two seconds and the count says how many had arrived.
  let entered=0, arrived=0, open;
  const gate=new Promise(done=>{ open=()=>{ arrived=arrived||entered; done(); }; });
  const timer=setTimeout(()=>open(),2000);
  const gated={...base,write:async(target,config)=>{ if(++entered===profiles) open(); await gate; return base.write(target,config); }};
  try {
   const changed=await withDriver(DRIVER,gated,()=>changeCompanySetting(db,{company,setting:'memory.memory_char_limit',value:2400}));
   assert.equal(changed.state,'written',JSON.stringify(changed));
  } finally { clearTimeout(timer); open(); }
  assert.equal(arrived,profiles,'every Agent profile and the shared space are written at the same time');
 } finally { await fake.close(); }
});

// #1212: an Agent's Advanced settings write any setting the Engine's description publishes for its profile through the
// one write path: checked against that description's type and choices (the Engine keeps any value it is sent,
// docs/engine-probes/settings-schema.md W2), read back, and logged with the value before and after. A refused family, a
// held key, a list, a group and a key the description does not name are refused before any write.
const described={...fixture.schema,
 'display.skin':{type:'string',description:'Display → Skin',category:'display'},
 // As the pinned Engine describes them: the second's default is nothing, which it calls a text, and reads "40" as 40.
 'goals.max_turns':{type:'number',description:'Goals → Max Turns',category:'goals'},
 'delegation.max_iterations':{type:'string',description:'Delegation → Max Iterations',category:'delegation'},
 'compression.threshold':{type:'number',description:'Compression → Threshold',category:'compression'},
 'display.show_reasoning':{type:'boolean',description:'Display → Show Reasoning',category:'display'},
 'agent.service_tier':{type:'select',description:'Fast mode',category:'agent',options:['','normal','fast','auto','cold']},
 'fallback_providers':{type:'list',description:'Fallback Providers',category:'general'},
 'display.extra':{type:'string',description:'Display → Extra',category:'display'},
 'bot_desktop.auto_start':{type:'boolean',description:'Bot Desktop → Auto Start',category:'bot_desktop'},
 'auxiliary.vision.api_key':{type:'string',description:'Auxiliary → Vision → Api Key',category:'auxiliary'},
 'monitoring.attrs.service.name':{type:'string',description:'Monitoring → Attrs → Service Name',category:'monitoring'},
};
test('a setting only the Engine describes is written to one Agent\'s profile, checked against the description, read back and logged (#1212)', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  fake.settings.configSchema={fields:described,category_order:[]};
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,agentProfile(writer),{display:{skin:'default',extra:{nested:1}},compression:{threshold:0.5},agent:{service_tier:''},
   fallback_providers:['a'],monitoring:{attrs:{'service.name':'hermes'}}});
  const {db,logged}=database();
  const change=(setting,value,agent=writer)=>withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,agent,setting,value}));
  const held=()=>fake.settings.profiles.get(agentProfile(writer)).config;
  // A text, a number, a yes/no and a choice: each written, its kept value in the answer, one log row with both values.
  for(const [setting,value] of [['display.skin','slate'],['compression.threshold',0.7],['display.show_reasoning',true],['agent.service_tier','fast']]) {
   const answer=await change(setting,value);
   assert.equal(answer.state,'written',`${setting} ${JSON.stringify(answer)}`);
   assert.equal(answer.value,value,`${setting}: the answer is the value the Engine reports after the write`);
   assert.equal(at(held(),setting),value,setting);
   assert.deepEqual(requestsOf(fake,'PUT').at(-1).body,{config:{[setting.split('.')[0]]:{[setting.split('.')[1]]:value}}},`${setting}: one key alone`);
  }
  assert.deepEqual(logged().map(entry=>[entry.agent,entry.setting,entry.old_value,entry.new_value]),[
   [writer,'display.skin','default','slate'],[writer,'compression.threshold',0.5,0.7],[writer,'display.show_reasoning',null,true],[writer,'agent.service_tier','','fast'],
  ],'one log row per kept change, with the Agent, the setting and the value before and after');
  // A key with a dot in one of its own parts is written where the config holds it (S1).
  assert.equal((await change('monitoring.attrs.service.name','gtm')).state,'written');
  assert.deepEqual(requestsOf(fake,'PUT').at(-1).body,{config:{monitoring:{attrs:{'service.name':'gtm'}}}});
  // A value of the wrong type or outside the choices is refused, with why, and nothing is written or logged.
  let puts=requestsOf(fake,'PUT').length, rowsBefore=logged().length;
  for(const [setting,value,problem] of [['compression.threshold','many','type'],['display.show_reasoning','no','type'],['display.skin',3,'type'],['agent.service_tier','warp','choice']])
   assert.deepEqual(await change(setting,value),{state:'invalid',problem},`${setting} ${String(value)}`);
  // A list and a group stay read-only; a key the description does not name is unknown.
  assert.deepEqual(await change('fallback_providers','b'),{state:'invalid',problem:'shape'});
  assert.deepEqual(await change('display.extra','x'),{state:'invalid',problem:'shape'});
  assert.deepEqual(await change('nowhere.at_all','x'),{state:'unknown'});
  // A described key whose group the profile's values do not hold could be nested or one literal key: it is refused.
  fake.settings.configSchema.fields['monitoring.other.service.name']={type:'string',description:'Monitoring → Other',category:'monitoring'};
  assert.deepEqual(await change('monitoring.other.service.name','x'),{state:'unknown'});
  // A refused family and a held key are refused before the Engine is asked.
  assert.deepEqual(await change('auxiliary.vision.api_key','sk-x'),{state:'notAllowed'});
  assert.deepEqual(await change('bot_desktop.auto_start',false),{state:'held'});
  // Only a listed setting is written Company-wide; a described one names its Agent.
  assert.deepEqual(await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(db,{company,setting:'display.skin',value:'x'})),{state:'unknown'});
  // How far one Agent's goal and sub-agents go is an Administrator's to set for that Agent, and nobody else's (#5582).
  Object.assign(held(),{goals:{max_turns:250},delegation:{max_iterations:null}});
  assert.deepEqual([(await change('goals.max_turns',40)).state,(await change('delegation.max_iterations','60')).state],['written','written']);
  assert.deepEqual([held().goals,held().delegation],[{max_turns:40},{max_iterations:'60'}]);
  puts+=2; rowsBefore+=2;
  assert.deepEqual(await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({owner:false}).db,{company,agent:writer,setting:'goals.max_turns',value:9})),{state:'notAllowed'});
  // A person who is not an Administrator changes nothing.
  assert.deepEqual(await withDriver(DRIVER,driver(fake),()=>changeCompanySetting(database({owner:false}).db,{company,agent:writer,setting:'display.skin',value:'x'})),{state:'notAllowed'});
  assert.equal(requestsOf(fake,'PUT').length,puts,'no refused write reached the Engine');
  assert.equal(logged().length,rowsBefore,'and none was logged');
  // A write the Engine did not keep is not kept, and leaves no log row.
  fake.settings.staleConfig=true;
  assert.equal((await change('display.skin','ember')).state,'mismatch');
  assert.equal(logged().length,rowsBefore,'a write the Engine dropped is not logged');
 } finally { await fake.close(); }
});

test('an Agent\'s approval policy and safety keys are written, lists included; every other approval and security key stays owned (#3707)', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer),{approvals:{deny:[]},security:{website_blocklist:{enabled:false,domains:[]}}});
  const at_=await profileOf(agentProfile(writer));
  const fixtureDefault=key=>at(fixture.defaults,key);
  assert.deepEqual(await writeSetting(at_,{setting:'approvals.mode',value:'manual'}),{state:'saved',old:fixtureDefault('approvals.mode'),new:'manual'},'approvals.mode');
  assert.deepEqual(await writeSetting(at_,{setting:'approvals.denial_breaker_threshold',value:0}),{state:'saved',old:fixtureDefault('approvals.denial_breaker_threshold'),new:0},'approvals.denial_breaker_threshold');
  assert.deepEqual(await writeSetting(at_,{setting:'security.redact_secrets',value:false}),{state:'saved',old:fixtureDefault('security.redact_secrets'),new:false},'security.redact_secrets');
  const deny=await writeSetting(at_,{setting:'approvals.deny',value:['git push --force*','rm -rf /']});
  assert.deepEqual(deny,{state:'saved',old:[],new:['git push --force*','rm -rf /']});
  assert.deepEqual(requestsOf(fake,'PUT').at(-1).body,{config:{approvals:{deny:['git push --force*','rm -rf /']}}},'a list is sent whole');
  assert.deepEqual((await writeSetting(at_,{setting:'approvals.deny',value:['git push --force*','rm -rf /']})).state,'unchanged','the same list again changes nothing');
  assert.equal((await writeSetting(at_,{setting:'security.website_blocklist.domains',value:['*.onion','pastebin.com']})).state,'saved');
  assert.equal((await writeSetting(at_,{setting:'security.website_blocklist.enabled',value:true})).state,'saved');
  const config=fake.settings.profiles.get(agentProfile(writer)).config;
  assert.deepEqual(config.approvals,{deny:['git push --force*','rm -rf /'],mode:'manual',denial_breaker_threshold:0});
  assert.deepEqual(config.security,{website_blocklist:{enabled:true,domains:['*.onion','pastebin.com']},redact_secrets:false});
  // Each bad value is refused before a write: a choice the Engine does not read, a list that is not text, one too long.
  const before=requestsOf(fake,'PUT').length;
  const bad=[['approvals.mode','yolo','choice'],['approvals.denial_breaker_threshold',-1,'limit'],
   ['approvals.deny','rm -rf /','type'],['approvals.deny',[1],'type'],['approvals.deny',['ok','ok'],'type'],['approvals.deny',[''],'type'],
   ['approvals.deny',Array.from({length:101},(_,each)=>`c${each}`),'limit'],['security.website_blocklist.domains',['not a site'],'type'],
   // A list sent to a key that holds one value is refused as any other wrong value is.
   ['approvals.mode',['off'],'choice'],['security.redact_secrets',['x'],'type'],['approvals.denial_breaker_threshold',['1'],'type']];
  for(const [setting,value,problem] of bad) assert.deepEqual(await writeSetting(at_,{setting,value}),{state:'invalid',problem},`${setting} ${JSON.stringify(value)}`);
  for(const setting of ['approvals.timeout','approvals.smart_policy','approvals.single_query_mode','approvals.cron_mode','security.allow_private_urls','security.website_blocklist.shared_files',
   'security.fake_ip_ranges','security.allow_lazy_installs','security.approval.transport']) {
   assert.equal(engineOwnsSetting(setting),true,setting);
   assert.deepEqual(await writeSetting(at_,{setting,value:'x'}),{state:'owned'},setting);
  }
  assert.equal(requestsOf(fake,'PUT').length,before,'no bad or owned value reached the Engine');
 } finally { await fake.close(); }
});

test('a list changed on a page that read it before another Administrator did keeps both changes (#4246)', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer),{approvals:{deny:['git push --force*','curl *']},security:{website_blocklist:{enabled:true,domains:['*.onion']}}});
  const at_=await profileOf(agentProfile(writer)); const config=()=>fake.settings.profiles.get(agentProfile(writer)).config;
  // This page read only the first line; it adds one, then takes the first away.
  const added=await writeSettings(at_,{pairs:[['approvals.deny',['git push --force*','rm -rf /']]],was:{'approvals.deny':['git push --force*']}});
  assert.deepEqual(added,{state:'saved',values:[{key:'approvals.deny',old:['git push --force*','curl *'],new:['git push --force*','curl *','rm -rf /']}]});
  await writeSettings(at_,{pairs:[['approvals.deny',['rm -rf /']]],was:{'approvals.deny':['git push --force*','rm -rf /']}});
  assert.deepEqual(config().approvals.deny,['curl *','rm -rf /']);
  // One another Administrator already took away or put in is no change.
  assert.equal((await writeSettings(at_,{pairs:[['approvals.deny',['gone','curl *']]],was:{'approvals.deny':['gone']}})).state,'unchanged');
  // The blocklist stays on while another's site is in it.
  await writeSettings(at_,{pairs:[['security.website_blocklist.domains',[]],['security.website_blocklist.enabled',false]],was:{'security.website_blocklist.domains':['pastebin.com']}});
  assert.deepEqual(config().security.website_blocklist,{enabled:true,domains:['*.onion']});
  // With no list read before, the list is the one sent, as ever.
  await writeSettings(at_,{pairs:[['approvals.deny',['only this']]]});
  assert.deepEqual(config().approvals.deny,['only this']);
 } finally { await fake.close(); }
});

test('an Agent\'s personality, compression, prompt caching, tool output and loop stop are written within the bounds the Engine reads (#3707)', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,agentProfile(writer),{});
  const at_=await profileOf(agentProfile(writer));
  const fixtureDefault=key=>at(fixture.defaults,key);
  for(const [setting,value] of [['display.personality','concise'],['compression.enabled',false],['compression.threshold',0.85],
   ['prompt_caching.cache_ttl','1h'],['tool_output.max_bytes',20000],['tool_loop_guardrails.hard_stop_enabled',true]]) {
   assert.deepEqual(await writeSetting(at_,{setting,value}),{state:'saved',old:fixtureDefault(setting),new:value},setting);
  }
  const config=fake.settings.profiles.get(agentProfile(writer)).config;
  assert.deepEqual(config.compression,{enabled:false,threshold:0.85});
  assert.deepEqual(config.prompt_caching,{cache_ttl:'1h'});
  // No personality is the Engine's empty name (hermes_cli/personality.py NEUTRAL_PERSONALITY_NAMES).
  assert.equal((await writeSetting(at_,{setting:'display.personality',value:''})).state,'saved');
  const before=requestsOf(fake,'PUT').length;
  // A name the Engine does not know is refused once the profile's own names are read, with the value it held.
  assert.deepEqual(await writeSetting(at_,{setting:'display.personality',value:'captain'}),{state:'invalid',problem:'choice',old:''});
  const bad=[['compression.threshold',0.2,'limit'],['compression.threshold',1.5,'limit'],
   ['prompt_caching.cache_ttl','2h','choice'],['tool_output.max_bytes',0,'limit'],['tool_output.max_bytes',1.5,'type'],
   ['tool_loop_guardrails.hard_stop_enabled','yes','type']];
  for(const [setting,value,problem] of bad) assert.deepEqual(await writeSetting(at_,{setting,value}),{state:'invalid',problem},`${setting} ${JSON.stringify(value)}`);
  assert.equal(requestsOf(fake,'PUT').length,before,'no bad value reached the Engine');
  // A personality the profile defines itself is one the Engine takes too (hermes_cli/personality.py available_personalities:
  // the built-ins, then `personalities`, then `agent.personalities`); another profile's is not this one's.
  profileOn(fake,agentProfile(writer),{personalities:{Stoic:'Calm and brief.'},agent:{personalities:{captain:{system_prompt:'Aye.'}}}});
  for(const value of ['stoic','captain']) assert.equal((await writeSetting(at_,{setting:'display.personality',value})).state,'saved',value);
  assert.deepEqual(await writeSetting(at_,{setting:'display.personality',value:'Stoic'}),{state:'invalid',problem:'choice',old:'captain'},'the Engine keeps its names lower case');
  profileOn(fake,agentProfile(writer),{});
  assert.deepEqual(await writeSetting(at_,{setting:'display.personality',value:'stoic'}),{state:'invalid',problem:'choice',old:''});
 } finally { await fake.close(); }
});
