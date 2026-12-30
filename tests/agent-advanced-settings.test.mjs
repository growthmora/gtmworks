import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { advancedSettings, readAdvancedSettings } from '../lib/agent-advanced-settings.mjs';
import { matchesSetting } from '../lib/setting-search.mjs';
import { engineOwnsSetting } from '../lib/engine-settings.mjs';
import { managedSettings } from '../lib/agent-toolsets.mjs';
import { engineServing } from './engine-records.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

// An Agent's Advanced settings (#1211): every setting the Engine describes for its profile, drawn from the Engine's own
// description and the profile's values, with nothing listed in gtmworks (docs/engine-probes/settings-schema.md).
const en=appMessages;
const company='10000000-0000-0000-0000-000000000001';
const writer='3a000000-0000-0000-0000-000000000021';
const hidden='3a000000-0000-0000-0000-000000000031';
const profile=`ag-${writer.replaceAll('-','')}`;

// A description as the pinned Engine gives one (S1, S2): dotted keys, each with its type, description and category, a
// select with its options, and the order of some categories.
const schema={category_order:['general','agent','memory'],fields:{
 'model':{type:'string',description:'Default model (e.g. anthropic/claude-sonnet-4.6)',category:'general'},
 'zeta.only_here':{type:'number',description:'A setting no gtmworks code names',category:'zeta'},
 'memory.memory_enabled':{type:'boolean',description:'Memory → Memory Enabled',category:'memory'},
 'agent.service_tier':{type:'select',description:'Fast mode: fast = always',category:'agent',options:['','fast','auto']},
 'fallback_providers':{type:'list',description:'Fallback Providers',category:'general'},
 'bot_desktop.auto_start':{type:'boolean',description:'Bot Desktop → Auto Start',category:'bot_desktop'},
 'terminal.cwd':{type:'string',description:'Terminal → Cwd',category:'terminal'},
 'auxiliary.vision.api_key':{type:'string',description:'Auxiliary → Vision → Api Key',category:'auxiliary'},
 'dashboard.basic_auth.password_hash':{type:'string',description:'Dashboard → Basic Auth → Password Hash',category:'display'},
 'monitoring.attrs.service.name':{type:'string',description:'Monitoring → Attrs → Service Name',category:'monitoring'},
 'display.extra':{type:'string',description:'Display → Extra',category:'display'},
}};
const config={model:'openai/gpt-5.5',zeta:{only_here:7},memory:{memory_enabled:false},agent:{service_tier:'auto'},fallback_providers:['a','b'],
 bot_desktop:{auto_start:true},terminal:{cwd:'/work/x'},auxiliary:{vision:{api_key:'sk-test-never-leaves'}},dashboard:{basic_auth:{password_hash:'hash-never-leaves'}},
 monitoring:{attrs:{'service.name':'hermes-gateway'}},display:{extra:{nested:1}}};

test('every setting the Engine describes is drawn, grouped in the Engine\'s category order, with its description, value and choices', () => {
 const read=advancedSettings({schema,config});
 // The named categories in the Engine's order, then the rest alphabetically, as its own dashboard draws them (S2).
 assert.deepEqual(read.categories.map(category=>category.name),['general','agent','memory','bot_desktop','display','monitoring','zeta']);
 const setting=key=>read.categories.flatMap(category=>category.settings).find(found=>found.key===key);
 assert.deepEqual(setting('agent.service_tier'),{key:'agent.service_tier',type:'select',description:'Fast mode: fast = always',choices:['','fast','auto'],value:'auto',shape:null,held:null,editable:true});
 assert.equal(setting('memory.memory_enabled').value,false);
 assert.equal(setting('model').value,'openai/gpt-5.5','a setting with a control elsewhere shows here too, with its real value');
 // A key with a dot in one of its own parts reads its value by the longest part the config holds (S1).
 assert.equal(setting('monitoring.attrs.service.name').value,'hermes-gateway');
});

test('a setting that is only in the Engine\'s description, and nowhere in gtmworks\'s code, is drawn', () => {
 const read=advancedSettings({schema,config});
 const made=read.categories.find(category=>category.name==='zeta')?.settings;
 assert.deepEqual(made,[{key:'zeta.only_here',type:'number',description:'A setting no gtmworks code names',choices:null,value:7,shape:null,held:null,editable:true}]);
 const source=readFileSync(new URL('../lib/agent-advanced-settings.mjs',import.meta.url),'utf8');
 assert.doesNotMatch(source,/only_here|service_tier|memory_enabled/,'the module names no setting of its own');
});

test('the families the write path refuses are not drawn, by the write path\'s own rule, and counted for the one line', () => {
 const read=advancedSettings({schema,config});
 const keys=read.categories.flatMap(category=>category.settings.map(setting=>setting.key));
 for(const key of Object.keys(schema.fields)) assert.equal(keys.includes(key),!engineOwnsSetting(key),key);
 assert.ok(!keys.includes('terminal.cwd'),'where commands run');
 assert.ok(!keys.includes('auxiliary.vision.api_key'),'a key');
 assert.ok(!keys.includes('dashboard.basic_auth.password_hash'),'the dashboard\'s sign-in');
 assert.equal(read.leftOut,3);
 assert.doesNotMatch(JSON.stringify(read),/never-leaves/,'a refused value never leaves the server');
});

test('a key the managed configuration holds is drawn as held, with its reason, from the module that describes that file', () => {
 const read=advancedSettings({schema,config});
 const held=read.categories.flatMap(category=>category.settings).filter(setting=>setting.held);
 assert.deepEqual(held.map(setting=>[setting.key,setting.held]),[['bot_desktop.auto_start',managedSettings['bot_desktop.auto_start']]]);
 for(const reason of new Set(Object.values(managedSettings))) {
  assert.ok(en[reason],`${reason} is in the catalogue`);
 }
});

test('how far one Agent\'s goal and sub-agents go is not held: both are drawn to be changed (#5582)', () => {
 const read=advancedSettings({schema:{fields:{'goals.max_turns':{type:'number',category:'goals'},'delegation.max_iterations':{type:'string',category:'delegation'}}},
  config:{goals:{max_turns:250},delegation:{max_iterations:null}}});
 assert.deepEqual(read.categories.flatMap(category=>category.settings).map(({key,value,held,editable})=>[key,value,held,editable]).sort(),
  [['delegation.max_iterations',null,null,true],['goals.max_turns',250,null,true]]);
});

test('a list or a group is shown as it is, marked as one gtmworks cannot edit yet', () => {
 const read=advancedSettings({schema,config});
 const setting=key=>read.categories.flatMap(category=>category.settings).find(found=>found.key===key);
 assert.deepEqual([setting('fallback_providers').shape,setting('fallback_providers').value],['list',['a','b']]);
 assert.deepEqual([setting('display.extra').shape,setting('display.extra').value],['group',{nested:1}]);
 assert.equal(setting('model').shape,null);
 // A group's own keys in a refused family never leave the server with it.
 const grouped=advancedSettings({schema:{fields:{'display.extra':schema.fields['display.extra']}},config:{display:{extra:{shown:1,api_key:'sk-test-never-leaves',auth:{token:'t'}}}}});
 assert.deepEqual(grouped.categories[0].settings[0].value,{shown:1,auth:{}});
});

// #1212: a text, number, yes/no or choice setting is editable; a held key, a list and a group are not, as the write path
// for an Engine setting refuses them.
test('a text, a number, a yes/no and a choice setting are editable; a held key, a list and a group are not', () => {
 const all=advancedSettings({schema,config}).categories.flatMap(category=>category.settings);
 const editable=Object.fromEntries(all.map(setting=>[setting.key,setting.editable]));
 assert.deepEqual(editable,{'model':true,'zeta.only_here':true,'memory.memory_enabled':true,'agent.service_tier':true,'fallback_providers':false,
  'bot_desktop.auto_start':false,'monitoring.attrs.service.name':true,'display.extra':false});
});

test('a search by a word of a name or a description keeps only the settings that hold it', () => {
 const all=advancedSettings({schema,config}).categories.flatMap(category=>category.settings);
 assert.deepEqual(all.filter(setting=>matchesSetting(setting,'fast mode')).map(setting=>setting.key),['agent.service_tier']);
 assert.deepEqual(all.filter(setting=>matchesSetting(setting,'ONLY_HERE')).map(setting=>setting.key),['zeta.only_here']);
 assert.deepEqual(all.filter(setting=>matchesSetting(setting,'memory')).map(setting=>setting.key),['memory.memory_enabled']);
 assert.equal(all.filter(setting=>matchesSetting(setting,'  ')).length,all.length,'an empty search keeps every setting');
 assert.equal(all.filter(setting=>matchesSetting(setting,'nothing-like-it')).length,0);
});

test('an Agent\'s Advanced settings are read from its own profile through the Engine driver, and stored nowhere', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.configSchema=schema;
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:structuredClone(config),credentials:{}});
  const writes=[];
  const db={rpc:async(name,args)=>{
   if(name==='company_engine_target') return {data:[{profile:`co-${company.replaceAll('-','')}`,profiles:[]}],error:null};
   if(name==='company_app_agents') return {data:args.c===company?[{agent:writer,name:'Writer',profile,main:false,own:true}]:[],error:null};
   writes.push(name); return {data:null,error:{message:`unexpected ${name}`}};
  }};
  const read=await readAdvancedSettings(db,{company,agent:writer});
  assert.equal(read.state,'found',JSON.stringify(read));
  assert.ok(read.categories.some(category=>category.settings.some(setting=>setting.key==='zeta.only_here'&&setting.value===7)));
  assert.equal(read.leftOut,3);
  assert.deepEqual(writes,[],'nothing is written to the database');
  assert.ok(fake.settings.managementRequests.every(request=>request.method==='GET'),'nothing is written to the Engine');
  // An Agent the reader is not shown is not found; a bad id is refused before any call.
  assert.equal((await readAdvancedSettings(db,{company,agent:hidden})).state,'noAgent');
  assert.equal((await readAdvancedSettings(db,{company,agent:'nope'})).state,'invalid');
 } finally { await fake.close(); }
});

test('an Engine that cannot be read answers its state and no settings', async () => {
 const fake=await engineServing(company);
 const db={rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:[{profile:`co-${company.replaceAll('-','')}`,profiles:[]}],error:null};
  if(name==='company_app_agents') return {data:args.c===company?[{agent:writer,name:'Writer',profile,main:false,own:true}]:[],error:null};
  return {data:null,error:{message:'unexpected'}};
 }};
 try {
  // The profile is not on the Engine: its description answers 404.
  const read=await readAdvancedSettings(db,{company,agent:writer});
  assert.notEqual(read.state,'found');
  assert.equal(read.categories,null);
 } finally { await fake.close(); }
});

test('the tab\'s own words are in the catalogue, and the Settings tab\'s group no longer says Advanced', () => {
 for(const key of ['settingsTabAdvanced','advancedSearch','advancedLeftOut','advancedHeld','advancedNotEditable','advancedNone','advancedUnread','advancedChoices','advancedReadOnly','settingsGroupMore',
  'advancedSaved','advancedWrongType','advancedNotAChoice','advancedOutOfRange','advancedNotKept','advancedHeldRefused','advancedOwnerOnly','advancedShared','advancedError']) {
  assert.ok(typeof en[key]==='string'&&en[key],`${key} in en`);
 }
 const overlay=readFileSync(new URL('../app/settings-page.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(overlay,/t\('settingsAdvanced'\)/,'the Settings tab\'s last group is renamed');
});
