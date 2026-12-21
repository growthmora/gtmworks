import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { withDriver, engineServing } from './engine-records.mjs';
import { settingLog } from './setting-log.mjs';
import { readConfig, readSavedConfig, writeConfig } from '../lib/engine/config.mjs';
import { readCompanyArchive, applyCompanyArchive, companyArchiveInterval, companyArchiveOptions } from '../lib/agent-archive.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { companyProfile, profileConfig } from '../lib/agent-toolsets.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';
const DRIVER={'config':'config.read','saved':'config.readSaved','write':'config.write'};

// #3912: auto-archive is set once for the whole Company, in hours or days, and swept within the hour. Saving writes the
// Engine's own sessions.auto_archive, sessions.auto_archive_days (0.5 for 12 hours) and sessions.min_interval_hours (1)
// into every Agent's profile, logged as the archive field's existing row; gtmworks stores no copy. An Administrator alone
// saves it; an Agent whose Engine does not answer is named and the rest are saved. A new Agent starts with the main
// Agent's keys.
const company='10000000-0000-0000-0000-000000000391';
const [lead,writer,ads]=['3b200000-0000-0000-0000-000000000011','3b200000-0000-0000-0000-000000000021','3b200000-0000-0000-0000-000000000031'];
const hex=id=>id.replaceAll('-','');
const mainProfile=companyProfile(company);
const writerProfile=`ag-${hex(writer)}`; const adsProfile=`ag-${hex(ads)}`;
const rows=[
 {agent:lead,name:'Lead',profile:mainProfile,main:true,own:true},
 {agent:writer,name:'Writer',profile:writerProfile,main:false,own:true},
 {agent:ads,name:'Ads',profile:adsProfile,main:false,own:true},
];
function sessions(fake,{owner=true,listed=rows}={}) {
 const log=settingLog();
 const db={auth:{getUser:async()=>({data:{user:{id:lead}}})},rpc:async(name,args)=>{
  const logged=log.answer(name,args); if(logged) return logged;
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:mainProfile,profiles:listed.map(row=>row.profile)}],error:null};
  if(name==='company_app_agents') return {data:listed,error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {db,log,logged:()=>log.args('log_agent_setting')};
}
const profileOn=(fake,profile,config={})=>fake.settings.profiles.set(profile,{soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config,credentials:{}});
const driverAt=fake=>{
 const at=target=>({...target,managementAddress:fake.managementAddress});
 return {config:target=>readConfig(at(target)),saved:target=>readSavedConfig(at(target)),write:(target,config)=>writeConfig(at(target),config)};
};
const run=(fake,fn)=>withDriver(DRIVER,driverAt(fake),fn);
const sessionsOf=(fake,profile)=>fake.settings.profiles.get(profile)?.config?.sessions;
const engine=async()=>{
 const fake=await engineServing(company);
 fake.settings.configDefaults={sessions:{auto_archive:false,auto_archive_days:3,min_interval_hours:24,retention_days:90}};
 return fake;
};

test('the Company choices are the approved values, each Company string is in English, and the interval is one hour', () => {
 assert.deepEqual(companyArchiveOptions,['off','0.5','1','3','7','30']);
 assert.equal(companyArchiveInterval,1);
 for(const key of ['settingsCompanyArchiveTitle','settingsCompanyArchiveLabel','settingsCompanyArchiveHint','settingsCompanyArchiveOff',
  'settingsCompanyArchive12h','settingsCompanyArchive1d','settingsCompanyArchive3d','settingsCompanyArchive7d','settingsCompanyArchive30d',
  'settingsCompanyArchiveOther','settingsCompanyArchiveDifferOne','settingsCompanyArchiveDifferTwo','settingsCompanyArchiveDifferFew',
  'settingsCompanyArchiveDifferMany','settingsCompanyArchiveUnread','settingsCompanyArchiveUnreadAgents','settingsCompanyArchiveReadOnly',
  'settingsCompanyArchiveApplied','settingsCompanyArchiveError']) assert.ok(typeof appMessages[key]==='string'&&appMessages[key],`${key} has English words`);
});

test('the Company control reads every Agent\'s archive choice and an Administrator saves 12 hours into every profile, with one archive row each', async () => {
 const fake=await engine();
 try {
  profileOn(fake,mainProfile,{sessions:{retention_days:30}});
  profileOn(fake,writerProfile,{sessions:{auto_archive:true,auto_archive_days:7}});
  profileOn(fake,adsProfile,{sessions:{auto_archive:true,auto_archive_days:14}});
  const {db}=sessions(fake);
  const read=await run(fake,()=>readCompanyArchive(db,{company}));
  assert.deepEqual(read,{state:'found',agents:[
   {agent:lead,name:'Lead',value:'off'},{agent:writer,name:'Writer',value:'7'},{agent:ads,name:'Ads',value:'14'}]});
  const saver=sessions(fake);
  const answer=await run(fake,()=>applyCompanyArchive(saver.db,{company,value:'0.5'}));
  assert.deepEqual(answer,{state:'applied',value:'0.5',agents:[
   {agent:lead,name:'Lead',outcome:'written'},{agent:writer,name:'Writer',outcome:'written'},{agent:ads,name:'Ads',outcome:'written'}]});
  assert.deepEqual(sessionsOf(fake,mainProfile),{retention_days:30,auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
  assert.deepEqual(sessionsOf(fake,writerProfile),{auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
  assert.deepEqual(sessionsOf(fake,adsProfile),{auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
  assert.deepEqual(saver.logged(),[
   {c:company,agent:lead,field:'archive',old_value:'off',new_value:'0.5'},
   {c:company,agent:writer,field:'archive',old_value:'7',new_value:'0.5'},
   {c:company,agent:ads,field:'archive',old_value:'14',new_value:'0.5'}]);
  // The same choice again writes nothing and logs no second row.
  const again=sessions(fake);
  assert.deepEqual((await run(fake,()=>applyCompanyArchive(again.db,{company,value:'0.5'}))).agents.map(row=>row.outcome),['unchanged','unchanged','unchanged']);
  assert.deepEqual(again.logged(),[]);
  // Off writes the switch off and the interval into every profile, with the existing archive row when Off differs.
  const off=await run(fake,()=>applyCompanyArchive(saver.db,{company,value:'off'}));
  assert.deepEqual(off.agents.map(row=>row.outcome),['written','written','written']);
  for(const profile of [mainProfile,writerProfile,adsProfile]) assert.deepEqual([sessionsOf(fake,profile).auto_archive,sessionsOf(fake,profile).min_interval_hours],[false,1]);
  assert.deepEqual(saver.logged().slice(-3).map(row=>row.new_value),['off','off','off']);
 } finally { await fake.close(); }
});

test('a Manager is refused the Company control, and an invalid choice writes nothing', async () => {
 const fake=await engine();
 try {
  for(const profile of [mainProfile,writerProfile,adsProfile]) profileOn(fake,profile,{sessions:{auto_archive:false}});
  const manager=sessions(fake,{owner:false});
  assert.deepEqual(await run(fake,()=>applyCompanyArchive(manager.db,{company,value:'0.5'})),{state:'notAllowed'});
  assert.deepEqual([sessionsOf(fake,mainProfile),sessionsOf(fake,writerProfile),sessionsOf(fake,adsProfile)],
   [{auto_archive:false},{auto_archive:false},{auto_archive:false}]);
  assert.deepEqual(manager.logged(),[]);
  const owner=sessions(fake);
  for(const value of ['2','12h','',null,7]) {
   assert.deepEqual(await run(fake,()=>applyCompanyArchive(owner.db,{company,value})),{state:'invalid'},String(value));
  }
  assert.deepEqual(owner.logged(),[]);
 } finally { await fake.close(); }
});

test('an Agent whose Engine does not answer is named and the rest are saved, and the next save completes it', async () => {
 const fake=await engine();
 try {
  for(const profile of [mainProfile,writerProfile,adsProfile]) profileOn(fake,profile,{sessions:{}});
  fake.settings.profileStatus.set(writerProfile,503);
  const saver=sessions(fake);
  const answer=await run(fake,()=>applyCompanyArchive(saver.db,{company,value:'1'}));
  assert.deepEqual(answer,{state:'applied',value:'1',agents:[
   {agent:lead,name:'Lead',outcome:'written'},{agent:writer,name:'Writer',outcome:'unreachable'},{agent:ads,name:'Ads',outcome:'written'}]});
  assert.deepEqual([sessionsOf(fake,mainProfile).auto_archive,sessionsOf(fake,mainProfile).auto_archive_days,sessionsOf(fake,mainProfile).min_interval_hours],[true,1,1]);
  assert.equal(sessionsOf(fake,writerProfile).auto_archive,undefined,'the profile whose Engine is down keeps its state');
  assert.deepEqual(saver.logged().map(row=>row.agent),[lead,ads]);
  fake.settings.profileStatus.clear();
  const again=await run(fake,()=>applyCompanyArchive(sessions(fake).db,{company,value:'1'}));
  assert.deepEqual(again.agents.map(row=>row.outcome),['unchanged','written','unchanged']);
  assert.deepEqual([sessionsOf(fake,writerProfile).auto_archive,sessionsOf(fake,writerProfile).auto_archive_days,sessionsOf(fake,writerProfile).min_interval_hours],[true,1,1]);
 } finally { await fake.close(); }
});

test('a new Agent made after the Company save starts with the main Agent\'s three keys', async () => {
 const fake=await engine();
 try {
  profileOn(fake,mainProfile,{sessions:{retention_days:30}});
  profileOn(fake,writerProfile,{}); profileOn(fake,adsProfile,{});
  const saver=sessions(fake);
  assert.equal((await run(fake,()=>applyCompanyArchive(saver.db,{company,value:'0.5'}))).state,'applied');
  const made=`ag-${'b'.repeat(32)}`;
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'};
  assert.equal((await provideProfile(connection,{name:made,soul:'',config:profileConfig(made),mainAgent:mainProfile})).state,'configured');
  const held=sessionsOf(fake,made);
  assert.deepEqual({auto_archive:held.auto_archive,auto_archive_days:held.auto_archive_days,min_interval_hours:held.min_interval_hours},
   {auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
  assert.equal(held.retention_days,undefined,'the main Agent\'s other sessions keys are not copied');
 } finally { await fake.close(); }
});

const require=createRequire(import.meta.url);
const server=require('next/server');
// The settings route with its database, permission check and Engine writing stubbed; applyCompanyArchive is the real
// service so the route test proves the Administrator's save reaches every profile and the Manager is refused first.
function settingsRoute(db,permitted=true) {
 const imports={
  'next/server':{...server,after:()=>{}},
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>permitted},
  '@/lib/agent-archive.mjs':{applyCompanyArchive},
 };
 const real=name=>name.startsWith('@/lib/')&&name.endsWith('.mjs')&&!(name in imports);
 const {outputText}=ts.transpileModule(readFileSync('app/api/agent-settings/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 const load=name=>imports[name]??(real(name)?require(name.replace(/^@\//,'../')):require(name));
 runInNewContext(outputText,{exports,require:load,URL,URLSearchParams,Error,Response,Request,Headers,process,performance});
 return exports;
}
const postSettings=(route,body)=>route.POST(new server.NextRequest('http://app.test/api/agent-settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));

test('the settings route saves Company auto-archive for an Administrator across every Agent and refuses a Manager', async () => {
 const fake=await engine();
 try {
  for(const profile of [mainProfile,writerProfile,adsProfile]) profileOn(fake,profile,{sessions:{}});
  const admin=sessions(fake);
  const saved=await run(fake,()=>postSettings(settingsRoute(admin.db,true),{company,setting:'archive',value:'0.5'}));
  assert.equal(saved.status,200);
  const answer=await saved.json();
  assert.equal(answer.value,'0.5');
  assert.equal(typeof answer.savedAt,'number');
  assert.deepEqual(answer.agents.map(row=>[row.agent,row.outcome]),[[lead,'written'],[writer,'written'],[ads,'written']]);
  for(const profile of [mainProfile,writerProfile,adsProfile]) assert.deepEqual(sessionsOf(fake,profile),{auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
  assert.deepEqual(admin.logged().map(row=>[row.agent,row.new_value]),[[lead,'0.5'],[writer,'0.5'],[ads,'0.5']]);
  // A Manager is refused by the route's permission before the service or any Engine profile is asked.
  const manager=sessions(fake,{owner:false});
  const refused=await run(fake,()=>postSettings(settingsRoute(manager.db,false),{company,setting:'archive',value:'7'}));
  assert.equal(refused.status,403);
  assert.deepEqual(await refused.json(),{error:'settingNotAllowed'});
  assert.deepEqual(manager.logged(),[]);
  assert.deepEqual(sessionsOf(fake,mainProfile),{auto_archive:true,auto_archive_days:0.5,min_interval_hours:1});
 } finally { await fake.close(); }
});
