import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { withDriver } from './engine-records.mjs';
import { readFileSync } from 'node:fs';
import { readConfig, readSavedConfig, readConfigSchema, readConfigDefaults, writeConfig } from '../lib/engine/config.mjs';
import { readSkills, readLearningGraph } from '../lib/engine/skills.mjs';
import { readAgentSettings, changeLearningMode, learningModeOf } from '../lib/engine-settings.mjs';
import { readCompanyLearning, readStoredLearning } from '../lib/company-learning.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'config':'config.read','saved':'config.readSaved','schema':'config.schema','defaults':'config.defaults','write':'config.write','profileModels':'models.ofProfiles','options':'models.read','writeModel':'models.write','voices':'speech.voices','speak':'speech.speak','read':'skills.read','learned':'skills.learned'};

// The Learning section (#28): a mode is the Engine's memory.write_approval and skills.write_approval. The Company's mode
// is applied to every Agent profile, never the shared space, and nothing is stored (#938, lib/learning-mode.mjs); one
// Agent's mode is its own profile only, and stays until the next apply; each Agent's mode is read back from its profile. What an Agent learned is its rules (agent_rules), the Skills the Engine's
// learning graph says it wrote on its own (#180), and the Company's approved lessons once for the Company.
const fixture=JSON.parse(readFileSync(new URL('./engine-schema.json',import.meta.url),'utf8'));
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,helper]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000041'];
const omar='20000000-0000-0000-0000-000000000001';
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const agentProfile=id=>`ag-${hex(id)}`;
const rows=[
 {agent:lead,name:'Lead',connection:'f1000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:writer,name:'Writer',connection:'f1000000-0000-0000-0000-000000000021',profile:agentProfile(writer),main:false,own:true},
 {agent:helper,name:'Helper',connection:'f1000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:false,own:false},
];
const at=(object,key)=>key.split('.').reduce((found,part)=>found&&typeof found==='object'?found[part]:undefined,object);
const setup=fake=>{ fake.settings.configDefaults=fixture.defaults; fake.settings.configSchema={fields:fixture.schema,category_order:[]}; };
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
const skillMd=(name,description='Writes the Friday recap.')=>`---\nname: ${name}\ndescription: ${description}\n---\n\nDo the thing.\n`;

const ruleRows=[
 {id:'c0000000-0000-0000-0000-000000000001',agent_id:lead,body:'Answer in short points',said_by:omar,said_at:'2026-11-18T10:00:00Z',removed_at:null,suggestion:null,teller:{name:'Omar'}},
 {id:'c0000000-0000-0000-0000-000000000002',agent_id:writer,body:'No emojis',said_by:omar,said_at:'2026-11-17T10:00:00Z',removed_at:'2026-11-18T11:00:00Z',suggestion:'approved',teller:{name:'Omar'}},
 {id:'c0000000-0000-0000-0000-000000000003',agent_id:writer,body:'Send the price list only when asked',said_by:omar,said_at:'2026-11-16T10:00:00Z',removed_at:null,suggestion:'approved',teller:{name:'Omar'}},
];
function database({owner=true,agents=rows,rules=ruleRows}={}) {
 const logged=[];
 const db={rpc:async(name,args)=>{
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c),profiles:[]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='log_engine_setting') { logged.push(args); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:(table)=>{
  if(table!=='agent_rules') return {select:()=>({eq:()=>({or:()=>({order:async()=>({data:null,error:{message:'unexpected'}})})})})};
  const query={select:()=>query,eq:()=>query,or:()=>query,order:async()=>({data:rules,error:null})};
  return query;
 }};
 return {db,logged};
}
const settingsDriver=fake=>({
 config:target=>readConfig({...target,managementAddress:fake.managementAddress}),
 saved:target=>readSavedConfig({...target,managementAddress:fake.managementAddress}),
 schema:target=>readConfigSchema({...target,managementAddress:fake.managementAddress}),
 defaults:target=>readConfigDefaults({...target,managementAddress:fake.managementAddress}),
 write:(target,config)=>writeConfig({...target,managementAddress:fake.managementAddress},config),
});
const driverAt=fake=>({
 ...settingsDriver(fake),
 read:target=>readSkills({...target,managementAddress:fake.managementAddress}),
 learned:target=>readLearningGraph({...target,managementAddress:fake.managementAddress}),
});
const approvalsOf=(fake,name)=>{ const config=fake.settings.profiles.get(name).config; return [at(config,'memory.write_approval'),at(config,'skills.write_approval')]; };
const requestsOf=(fake,method)=>fake.settings.managementRequests.filter(request=>request.method===method);

test('the mode is both write approvals: by itself is two offs, ask first is two ons, and one of each reads mixed', () => {
 const settings=(memory,skills)=>[{key:'memory.write_approval',value:memory},{key:'skills.write_approval',value:skills}];
 assert.equal(learningModeOf(settings(false,false)),'auto');
 assert.equal(learningModeOf(settings(true,true)),'ask');
 assert.equal(learningModeOf(settings(true,false)),'mixed');
 assert.equal(learningModeOf(settings(false,true)),'mixed');
 assert.equal(learningModeOf(null),null,'a profile whose mode cannot be read has none');
});

test('the Company\'s mode is applied to every Agent profile but never the shared space, and each Agent\'s two values read back', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,space);
  const {db,logged}=database();
  const applied=await withDriver(DRIVER,settingsDriver(fake),()=>applyCompanySetting(db,{company,setting:'learningMode',value:'ask'}));
  assert.equal(applied.state,'applied',JSON.stringify(applied));
  assert.deepEqual(applied.agents.map(agent=>[agent.agent,agent.outcome]),[[lead,'written'],[writer,'written'],[helper,'written']]);
  for(const name of [companyProfile(company),agentProfile(writer)]) assert.deepEqual(approvalsOf(fake,name),[true,true],`${name} asks first`);
  assert.deepEqual(approvalsOf(fake,space),[undefined,undefined],'the shared space holds no Company mode for Agents to follow');
  assert.ok(!requestsOf(fake,'PUT').some(request=>request.path.includes(space)),'the shared space is never written');
  // Read back from each Agent's own profile through the settings reader.
  for(const agent of [lead,writer,helper]) {
   const read=await withDriver(DRIVER,settingsDriver(fake),()=>readAgentSettings(db,{company,agent}));
   assert.equal(learningModeOf(read.agents[0].settings),'ask',`${agent} reads ask first`);
  }
  // Lead and Helper share the main Agent's profile while the worker moves Helper: one write, and each Agent is logged.
  assert.deepEqual(logged.map(entry=>[entry.agent,entry.setting,entry.old_value,entry.new_value]),[
   [lead,'memory.write_approval',false,true],[lead,'skills.write_approval',false,true],
   [writer,'memory.write_approval',false,true],[writer,'skills.write_approval',false,true],
   [helper,'memory.write_approval',false,true],[helper,'skills.write_approval',false,true],
  ],'each Agent is one log row per setting it changed');
  // One Agent's own mode writes that Agent's own profile only, and remembers nothing (the database answers no other call).
  const beforeOwn=requestsOf(fake,'PUT').length;
  const alone=await withDriver(DRIVER,settingsDriver(fake),()=>changeLearningMode(db,{company,agent:writer,mode:'auto'}));
  assert.equal(alone.state,'written',JSON.stringify(alone));
  assert.deepEqual(approvalsOf(fake,agentProfile(writer)),[false,false]);
  assert.deepEqual(approvalsOf(fake,companyProfile(company)),[true,true],'the main Agent keeps ask first');
  assert.deepEqual(requestsOf(fake,'PUT').slice(beforeOwn).map(request=>request.path),[`/api/config?profile=${agentProfile(writer)}`,`/api/config?profile=${agentProfile(writer)}`],'that Agent\'s own profile alone, once per setting');
  const reread=await withDriver(DRIVER,driverAt(fake),()=>readCompanyLearning(db,{company}));
  assert.deepEqual(reread.agents.map(agent=>[agent.name,agent.mode,'follow' in agent]),[['Lead','ask',false],['Writer','auto',false],['Helper','ask',false]]);
  // The Agent changed alone keeps its mode until the Company's is applied again, which then writes over it.
  const again=await withDriver(DRIVER,settingsDriver(fake),()=>applyCompanySetting(db,{company,setting:'learningMode',value:'ask'}));
  assert.deepEqual(again.agents.map(agent=>[agent.agent,agent.outcome]),[[lead,'unchanged'],[writer,'written'],[helper,'unchanged']]);
  assert.deepEqual(approvalsOf(fake,agentProfile(writer)),[true,true]);
 } finally { await fake.close(); }
});

test('the main Agent chooses its own mode on its `co-` profile, as any Agent does, and nothing is stored', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  const alone=rows.filter(row=>row.agent!==helper);
  for(const row of alone) profileOn(fake,row.profile);
  profileOn(fake,space);
  const {db}=database({agents:alone});
  // #425: before, the Engine took the write and the database then refused the main Agent as shared.
  const changed=await withDriver(DRIVER,settingsDriver(fake),()=>changeLearningMode(db,{company,agent:lead,mode:'ask'}));
  assert.equal(changed.state,'written',JSON.stringify(changed));
  assert.deepEqual(approvalsOf(fake,companyProfile(company)),[true,true]);
  assert.ok(requestsOf(fake,'PUT').every(request=>request.path.includes(companyProfile(company))),'only its own profile is written');
 } finally { await fake.close(); }
});

test('the mode changes for the Owner only, before the Engine is asked; "follow", a Company-wide write here and an unknown mode write nothing', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,space);
  const before=requestsOf(fake,'PUT').length;
  const denied=await withDriver(DRIVER,settingsDriver(fake),()=>changeLearningMode(database({owner:false}).db,{company,agent:writer,mode:'ask'}));
  assert.deepEqual(denied.state,'notAllowed');
  const deniedApply=await withDriver(DRIVER,settingsDriver(fake),()=>applyCompanySetting(database({owner:false}).db,{company,setting:'learningMode',value:'ask'}));
  assert.deepEqual(deniedApply.state,'notAllowed');
  for(const request of [{agent:writer,mode:'sometimes'},{agent:writer,mode:'follow'},{mode:'ask'}]) {
   const invalid=await withDriver(DRIVER,settingsDriver(fake),()=>changeLearningMode(database().db,{company,...request}));
   assert.deepEqual(invalid.state,'invalid',JSON.stringify(request));
  }
  assert.equal(requestsOf(fake,'PUT').length,before,'no value reached the Engine');
 } finally { await fake.close(); }
});

test('what an Agent learned is read beside its mode: its rules including a removed one, its learned Skills, and the Company\'s lessons once', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,companyProfile(company),{memory:{write_approval:true},skills:{write_approval:true}});
  profileOn(fake,agentProfile(writer),{memory:{write_approval:true}});
  profileOn(fake,space);
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap')],['hub-skill',skillMd('hub-skill')]]));
  fake.settings.skillProvenance.set(`${agentProfile(writer)}:hub-skill`,'hub');
  fake.settings.learnedSkills.set(agentProfile(writer),new Set(['weekly-recap']));
  const {db}=database();
  const read=await withDriver(DRIVER,driverAt(fake),()=>readCompanyLearning(db,{company}));
  assert.equal(read.state,'found',JSON.stringify(read));
  assert.deepEqual(read.agents.map(agent=>[agent.name,agent.own,agent.shared,agent.mode]),[['Lead',true,true,'ask'],['Writer',true,false,'mixed'],['Helper',false,true,'ask']],'the main Agent profile is shared with Helper; Writer has one approval on and one off');
  assert.deepEqual(read.agents.find(agent=>agent.id===writer).learned,[{name:'weekly-recap',description:'Writes the Friday recap.'}],'only the Skill the learning graph marks is learned');
  assert.deepEqual(read.rules.map(rule=>[rule.id,rule.agent,rule.body,rule.removed,rule.shared]),[
   ['c0000000-0000-0000-0000-000000000001',lead,'Answer in short points',false,false],
   ['c0000000-0000-0000-0000-000000000002',writer,'No emojis',true,true],
   ['c0000000-0000-0000-0000-000000000003',writer,'Send the price list only when asked',false,true],
  ],'a removed rule is still listed for bringing back, and an approved rule is the team\'s');
  assert.deepEqual(read.lessons.map(lesson=>lesson.id),['c0000000-0000-0000-0000-000000000003'],'the Company\'s lessons are its approved rules that are not removed, once');
  // An Engine that cannot be read leaves the modes and the learned Skills unknown, never empty; the rules stay readable.
  const unread=await withDriver(DRIVER,{...driverAt(fake),read:async()=>({state:'unreachable',skills:null})},()=>withNoEngine(company,()=>readCompanyLearning(db,{company})));
  assert.deepEqual(unread.agents.map(agent=>[agent.name,agent.mode,agent.learned]),[['Lead',null,null],['Writer',null,null],['Helper',null,null]]);
  assert.equal(unread.rules.length,3,'the rules are the database\'s, readable without the Engine');
  // What the database holds is read on its own, before the Engine (#898): the same Agents and rules, and no Engine call.
  const asked=fake.settings.managementRequests.length;
  const stored=await withDriver(DRIVER,driverAt(fake),()=>readStoredLearning(db,{company}));
  assert.deepEqual(stored.agents.map(agent=>[agent.name,agent.own,agent.shared,agent.mode,agent.learned]),[['Lead',true,true,null,null],['Writer',true,false,null,null],['Helper',false,true,null,null]]);
  assert.deepEqual(stored.rules,read.rules);
  assert.deepEqual(stored.lessons,read.lessons);
  assert.equal(fake.settings.managementRequests.length,asked,'the Engine is not asked');
 } finally { await fake.close(); }
});

// #436, #938: an apply of the Company's mode reads every Agent's profile, then writes those that differ. One Agent's own
// mode made while that apply waits on the Engine runs after it for the Company, so the Engine ends on that Agent's choice.
test('an Agent\'s own mode made during an apply of the Company\'s mode ends with the Engine holding that Agent\'s choice', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  const alone=rows.filter(row=>row.agent!==helper);
  for(const row of alone) profileOn(fake,row.profile);
  profileOn(fake,space);
  const {db}=database({agents:alone});
  // Settled once the Agent's own choice has ended; made before the apply starts writing, so the hold below waits on it.
  let agentFinished=()=>{};
  const agentEnded=new Promise(resolve=>{ agentFinished=resolve; });
  let released=null;
  // The apply's writes wait on the Engine until the Agent's own choice has finished, or a while when that choice waits
  // on the apply itself.
  const held={...settingsDriver(fake),write:async(target,config)=>{
   released??=Promise.race([agentEnded,new Promise(resolve=>setTimeout(resolve,300))]);
   await released;
   return settingsDriver(fake).write(target,config);
  }};
  const companyWide=withDriver(DRIVER,held,()=>applyCompanySetting(db,{company,setting:'learningMode',value:'ask'}));
  // The Agent's choice starts once the apply has read what every Agent holds.
  while(!released) await new Promise(resolve=>setTimeout(resolve,5));
  const agentDone=withDriver(DRIVER,settingsDriver(fake),()=>changeLearningMode(db,{company,agent:writer,mode:'auto'})).finally(agentFinished);
  const [wide,own]=await Promise.all([companyWide,agentDone]);
  assert.equal(wide.state,'applied',JSON.stringify(wide));
  assert.equal(own.state,'written',JSON.stringify(own));
  assert.deepEqual(approvalsOf(fake,agentProfile(writer)),[false,false],'the Engine holds the Writer\'s own by itself');
  assert.deepEqual(approvalsOf(fake,companyProfile(company)),[true,true],'the main Agent took the Company\'s ask first');
 } finally { await fake.close(); }
});
