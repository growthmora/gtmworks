import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { withDriver, engineServing } from './engine-records.mjs';
import { settingLog } from './setting-log.mjs';
import { readConfig, readSavedConfig, writeConfig } from '../lib/engine/config.mjs';
import { readAgentArchive, changeAgentArchive, archiveKeys, archiveIntervalKey, validArchive } from '../lib/agent-archive.mjs';
import { engineSettings, settingsSchemaProblems } from '../lib/engine-settings.mjs';
import { settingLabels } from '../lib/engine-setting-labels.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';
const DRIVER={'config':'config.read','saved':'config.readSaved','write':'config.write'};

// #1470: stale Conversations of an Agent are archived by the Engine's own sweep, `sessions.auto_archive` with
// `sessions.auto_archive_days` of the Agent's own profile (hermes_cli/config_defaults.py 2267-2271, gateway/run.py
// _housekeeping_state_db_maintenance; docs/engine-probes/session-auto-archive.md). gtmworks draws the two keys for a Manager
// and up and writes them straight into the profile: it runs no archiving job and keeps no copy. check_agent_setting
// checks the Role before the Engine is written, and one Company log row names the change, Off or the days.
const company='10000000-0000-0000-0000-000000000001';
const [lead,helper]=['3b200000-0000-0000-0000-000000000011','3b200000-0000-0000-0000-000000000021'];
// The helper has moved to a profile of its own.
const rows=[
 {agent:lead,name:'Lead',connection:'f2000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:helper,name:'Helper',connection:'f2000000-0000-0000-0000-000000000011',profile:'ag-3b200000000000000000000000000021',main:false,own:false},
];
// What the database answers for every Agent of the Company, seen by the person or not: whether its profile is its alone.
const alone=rows.map(row=>({agent:row.agent,name:row.name,profile:row.profile,own:row.own,choosable:row.own}));
function sessions(fake,{refuse=null,agents=rows,models=alone}={}) {
 const log=settingLog(); const checked=[];
 const db={rpc:async(name,args)=>{
  const logged=log.answer(name,args); if(logged) return logged;
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c)}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='company_agent_models') return {data:models,error:null};
  if(name==='check_agent_setting') { checked.push(args); return {data:null,error:refuse?{message:refuse}:null}; }
  return {data:null,error:{message:'unexpected'}};
 }};
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {db,log,checked,logged:()=>log.args('log_agent_setting')};
}
// The Engine's own defaults for the two keys: the fake merges them over what a profile saved, as get_config does.
const engine=async()=>{ const fake=await engineServing(company); fake.settings.configDefaults={sessions:{auto_archive:false,auto_archive_days:3,retention_days:90}}; return fake; };
const driverAt=fake=>{
 const at=target=>({...target,managementAddress:fake.managementAddress});
 return {config:target=>readConfig(at(target)),saved:target=>readSavedConfig(at(target)),write:(target,config)=>writeConfig(at(target),config)};
};
const profileOn=(fake,config={})=>fake.settings.profiles.set(companyProfile(company),{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
const writes=fake=>fake.settings.managementRequests.filter(request=>request.method==='PUT'&&request.path.startsWith('/api/config'));
const saved=fake=>fake.settings.profiles.get(companyProfile(company))?.config||{};
const run=(fake,fn)=>withDriver(DRIVER,driverAt(fake),fn);

test('the two keys are the Engine\'s own, listed with their type, default and source, and named in the catalogue', () => {
 assert.deepEqual(archiveKeys,{on:'sessions.auto_archive',days:'sessions.auto_archive_days'});
 assert.equal(archiveIntervalKey,'sessions.min_interval_hours');
 const on=engineSettings.find(entry=>entry.key==='sessions.auto_archive');
 const days=engineSettings.find(entry=>entry.key==='sessions.auto_archive_days');
 const interval=engineSettings.find(entry=>entry.key==='sessions.min_interval_hours');
 assert.deepEqual([on?.type,on?.where,on?.default],['boolean','profile',false]);
 assert.deepEqual([days?.type,days?.where,days?.default,days?.limits?.min,days?.limits?.integer],['number','profile',3,0.5,undefined]);
 assert.deepEqual([interval?.type,interval?.where,interval?.default,interval?.limits?.min,interval?.limits?.integer],['number','profile',24,1,true]);
 // The pinned release's own schema and defaults carry the two keys it publishes, and min_interval_hours names its source.
 const pinned=JSON.parse(readFileSync(new URL('./engine-schema.json',import.meta.url),'utf8'));
 assert.deepEqual(settingsSchemaProblems([on,days,interval],{fields:pinned.schema},pinned.defaults),[]);
 const en=appMessages;
 for(const key of [settingLabels['sessions.auto_archive'],settingLabels['sessions.auto_archive_days'],settingLabels['sessions.min_interval_hours'],
  'logFieldArchive','logArchiveAfter','logArchiveAfterHours','settingsGroupConversations','settingsArchiveIdle','settingsArchiveIdleHint',
  'settingsArchiveDays','settingsArchiveDaysUnit','settingsArchiveOff','settingsArchive12Hours']) {
  assert.ok(typeof en[key]==='string'&&en[key],`${key} has English words`);
 }
});

test('the Agent\'s own profile is read: off with the Engine\'s 3 days when it saved nothing, and what it saved otherwise', async () => {
 const fake=await engine();
 try {
  profileOn(fake,{});
  const {db}=sessions(fake);
  assert.deepEqual(await run(fake,()=>readAgentArchive(db,{company,agent:lead})),{state:'found',own:true,on:false,days:3});
  profileOn(fake,{sessions:{auto_archive:true,auto_archive_days:14}});
  assert.deepEqual(await run(fake,()=>readAgentArchive(db,{company,agent:lead})),{state:'found',own:true,on:true,days:14});
  assert.equal((await run(fake,()=>readAgentArchive(db,{company,agent:helper}))).own,false);
  // 12 hours reads as the half day (#3912), and turning it off logs the half day it held.
  profileOn(fake,{sessions:{auto_archive:true,auto_archive_days:0.5}});
  assert.deepEqual(await run(fake,()=>readAgentArchive(db,{company,agent:lead})),{state:'found',own:true,on:true,days:0.5});
  const {db:saver,logged}=sessions(fake);
  assert.equal((await run(fake,()=>changeAgentArchive(saver,{company,agent:lead,archive:{on:false,days:1}}))).state,'written');
  assert.deepEqual(logged().at(-1),{c:company,agent:lead,field:'archive',old_value:'0.5',new_value:'off'});
  assert.equal(await run(fake,()=>readAgentArchive(db,{company,agent:'3b200000-0000-0000-0000-0000000000ff'})),null,'an Agent the person does not see');
 } finally { await fake.close(); }
});

test('a Manager turns it on: both keys go in one write, read back, every other key is kept, and one log row says the days', async () => {
 const fake=await engine();
 try {
  profileOn(fake,{sessions:{retention_days:30},memory:{memory_char_limit:2600}});
  const {db,logged,checked}=sessions(fake);
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true,days:7}})),{state:'written',archive:{on:true,days:7}});
  assert.deepEqual(checked,[{c:company,agent:lead}],'the Role is checked before the Engine is written');
  assert.deepEqual(writes(fake).map(request=>request.body),[{config:{sessions:{auto_archive:true,auto_archive_days:7}}}],'one body, both keys');
  assert.deepEqual(saved(fake),{sessions:{retention_days:30,auto_archive:true,auto_archive_days:7},memory:{memory_char_limit:2600}});
  assert.deepEqual(logged(),[{c:company,agent:lead,field:'archive',old_value:'off',new_value:'7'}]);
  // The same values again write nothing and log nothing.
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true,days:7}})),{state:'written',archive:{on:true,days:7}});
  assert.equal(writes(fake).length,1); assert.equal(logged().length,1);
  // Off sends only the switch, and the days the Engine holds stay for the next time it is turned on.
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:false,days:7}})),{state:'written',archive:{on:false,days:7}});
  assert.deepEqual(writes(fake).at(-1).body,{config:{sessions:{auto_archive:false}}});
  assert.deepEqual(logged().at(-1),{c:company,agent:lead,field:'archive',old_value:'7',new_value:'off'});
  // The Agent's own control saves 12 hours as the half day (#3912).
  const twelve=sessions(fake);
  assert.deepEqual(await run(fake,()=>changeAgentArchive(twelve.db,{company,agent:lead,archive:{on:true,days:0.5}})),{state:'written',archive:{on:true,days:0.5}});
  assert.deepEqual(writes(fake).at(-1).body,{config:{sessions:{auto_archive:true,auto_archive_days:0.5}}});
  assert.deepEqual(twelve.logged(),[{c:company,agent:lead,field:'archive',old_value:'off',new_value:'0.5'}]);
 } finally { await fake.close(); }
});

// #1545: a save whose row the database did not take says it failed, and the same save again completes the one row.
test('a save whose log row failed is completed by the same save again, and a third writes no second row', async () => {
 const fake=await engine();
 try {
  profileOn(fake,{});
  const {db,log,logged}=sessions(fake);
  log.failWrite();
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true,days:7}})),
   {state:'failed',archive:null},'the save says its row is missing');
  assert.deepEqual(saved(fake).sessions,{auto_archive:true,auto_archive_days:7},'the Engine still holds the change');
  assert.deepEqual(logged(),[]);
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true,days:7}})),
   {state:'written',archive:{on:true,days:7}});
  assert.deepEqual(logged(),[{c:company,agent:lead,field:'archive',old_value:null,new_value:'7'}],
   'the same save again completes the one row, naming no value before it (none was logged)');
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true,days:7}})),
   {state:'written',archive:{on:true,days:7}});
  assert.equal(logged().length,1,'a third save writes none');
 } finally { await fake.close(); }
});

test('only what the person changed is sent: days saved from a stale draft do not turn the sweep on again', async () => {
 const fake=await engine();
 try {
  // Someone else turned it off after this draft was read; this person changed only the days.
  profileOn(fake,{sessions:{auto_archive:false,auto_archive_days:14}});
  const {db,logged}=sessions(fake);
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{days:30}})),{state:'written',archive:{on:false,days:30}});
  assert.deepEqual(writes(fake).at(-1).body,{config:{sessions:{auto_archive_days:30}}},'the switch is not sent');
  assert.deepEqual(saved(fake).sessions,{auto_archive:false,auto_archive_days:30});
  assert.equal(logged().length,0,'it reads Off before and after, so no row says it changed');
  // The switch alone keeps the days the Engine holds, and the row says them.
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true}})),{state:'written',archive:{on:true,days:30}});
  assert.deepEqual(writes(fake).at(-1).body,{config:{sessions:{auto_archive:true}}});
  assert.deepEqual(logged(),[{c:company,agent:lead,field:'archive',old_value:'off',new_value:'30'}]);
  // Turned on over 12 hours the Engine holds, the half day stays; a fraction it does not count as 12 hours or a whole
  // day is written as the next whole day.
  profileOn(fake,{sessions:{auto_archive:false,auto_archive_days:0.5}});
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true}})),{state:'written',archive:{on:true,days:0.5}});
  assert.deepEqual(saved(fake).sessions,{auto_archive:true,auto_archive_days:0.5});
  assert.deepEqual(logged().at(-1),{c:company,agent:lead,field:'archive',old_value:'off',new_value:'0.5'});
  profileOn(fake,{sessions:{auto_archive:false,auto_archive_days:0.25}});
  assert.deepEqual(await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive:{on:true}})),{state:'written',archive:{on:true,days:1}});
  assert.deepEqual(saved(fake).sessions,{auto_archive:true,auto_archive_days:1});
  assert.deepEqual(logged().at(-1),{c:company,agent:lead,field:'archive',old_value:'off',new_value:'1'});
 } finally { await fake.close(); }
});

test('a value the Engine would not count as whole days, a Contributor, and an Agent on a shared profile write nothing', async () => {
 const fake=await engine();
 try {
  profileOn(fake,{});
  const {db,logged}=sessions(fake);
  for(const archive of [{on:true,days:0},{on:true,days:1000000},{on:true,days:-1},{on:true,days:1.5},{on:true,days:'7'},{on:'yes',days:7},{},null,[],{on:true,days:7,extra:1}]) {
   assert.equal((await run(fake,()=>changeAgentArchive(db,{company,agent:lead,archive}))).state,'invalid',JSON.stringify(archive));
   // The route asks the same question before it writes any field, so a bad one saves nothing beside it.
   assert.equal(validArchive(archive),false,JSON.stringify(archive));
  }
  assert.equal(validArchive({on:true,days:999999}),true); assert.equal(validArchive({on:true,days:0.5}),true); assert.equal(validArchive({on:false,days:1}),true);
  assert.equal(validArchive({on:true}),true,'the switch alone'); assert.equal(validArchive({days:30}),true,'the days alone');
  assert.equal((await run(fake,()=>changeAgentArchive(db,{company,agent:helper,archive:{on:true,days:7}}))).state,'notOwn');
  const contributor=sessions(fake,{refuse:'agentSettingNotAllowed'});
  assert.equal((await run(fake,()=>changeAgentArchive(contributor.db,{company,agent:lead,archive:{on:true,days:7}}))).state,'notAllowed');
  // An Agent whose profile another Agent still runs on (moving off the main Agent's), here one this Manager is not shown:
  // the sweep would archive that Agent's idle Conversations too, so the database's answer for the whole Company (not the
  // Agents the person sees) reads it as shared, and the save is refused before the Engine is written.
  const shared=sessions(fake,{agents:[rows[0]],models:[{...alone[0],choosable:false}]});
  assert.equal((await run(fake,()=>readAgentArchive(shared.db,{company,agent:lead}))).own,false);
  assert.equal((await run(fake,()=>changeAgentArchive(shared.db,{company,agent:lead,archive:{on:true,days:7}}))).state,'notOwn');
  assert.equal(writes(fake).length,0); assert.equal(logged().length+contributor.logged().length+shared.logged().length,0);
 } finally { await fake.close(); }
});
