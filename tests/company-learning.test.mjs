import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { withDriver } from './engine-records.mjs';
import { readFileSync } from 'node:fs';
import { readConfig, readSavedConfig, readConfigSchema, readConfigDefaults, writeConfig } from '../lib/engine/config.mjs';
import { readSkills, readLearningGraph } from '../lib/engine/skills.mjs';
import { changeCompanySetting, changeCompanySettings } from '../lib/engine-settings.mjs';
import { readCompanyLearning, readStoredLearning } from '../lib/company-learning.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'config':'config.read','saved':'config.readSaved','schema':'config.schema','defaults':'config.defaults','write':'config.write','profileModels':'models.ofProfiles','options':'models.read','writeModel':'models.write','voices':'speech.voices','speak':'speech.speak','read':'skills.read','learned':'skills.learned'};

// The Learning section (#28): what an Agent learned is the Skills the Engine's learning graph says it wrote on its own
// (#180); the rules an Agent was told and the Company's lessons left with the rule record (#929), so the reader reads no
// table. Every Agent learns by itself (#1483, ADR 0046): no learning mode is read, applied or written, and either of the
// Engine's write approvals is a key the managed configuration holds, refused before the Engine is asked.
const fixture=JSON.parse(readFileSync(new URL('./engine-schema.json',import.meta.url),'utf8'));
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,helper]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000041'];
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const agentProfile=id=>`ag-${hex(id)}`;
const rows=[
 {agent:lead,name:'Lead',connection:'f1000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:writer,name:'Writer',connection:'f1000000-0000-0000-0000-000000000021',profile:agentProfile(writer),main:false,own:true},
 {agent:helper,name:'Helper',connection:'f1000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:false,own:false},
];
const setup=fake=>{ fake.settings.configDefaults=fixture.defaults; fake.settings.configSchema={fields:fixture.schema,category_order:[]}; };
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
const skillMd=(name,description='Writes the Friday recap.')=>`---\nname: ${name}\ndescription: ${description}\n---\n\nDo the thing.\n`;

function database({owner=true,agents=rows}={}) {
 const logged=[];
 const db={rpc:async(name,args)=>{
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c),profiles:[]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='log_engine_setting') { logged.push(args); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:(table)=>{ throw new Error(`the Learning section reads no table: ${table}`); }};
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
const requestsOf=(fake,method)=>fake.settings.managementRequests.filter(request=>request.method===method);

test('no learning mode is applied, and neither write approval is written, for the Company or one Agent, before the Engine is asked', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  for(const row of rows) profileOn(fake,row.profile);
  profileOn(fake,space);
  const {db,logged}=database();
  const before=requestsOf(fake,'PUT').length;
  const on=run=>withDriver(DRIVER,settingsDriver(fake),run);
  // The Company's apply has no learning mode any more: it is not a setting it knows.
  for(const value of ['ask','auto']) assert.deepEqual(await on(()=>applyCompanySetting(db,{company,setting:'learningMode',value})),{state:'unknown'},value);
  for(const key of ['memory.write_approval','skills.write_approval']) {
   // Applied from an Agent's Advanced settings to every Agent: a key the managed configuration holds.
   assert.deepEqual(await on(()=>applyCompanySetting(db,{company,setting:'advanced',key,value:true})),{state:'held'},`${key} applied to every Agent`);
   // One Agent's own setting, and the Company-wide form's.
   assert.deepEqual(await on(()=>changeCompanySetting(db,{company,agent:writer,setting:key,value:true})),{state:'held'},`${key} for one Agent`);
   assert.deepEqual(await on(()=>changeCompanySetting(db,{company,setting:key,value:true})),{state:'held'},`${key} for the Company`);
   // Saved beside another setting of one Agent: the pair is refused whole.
   assert.equal((await on(()=>changeCompanySettings(db,{company,agent:writer,settings:{'memory.memory_enabled':true,[key]:true}}))).state,'unknown',`${key} saved with another`);
  }
  assert.equal(requestsOf(fake,'PUT').length,before,'no value reached the Engine');
  assert.deepEqual(logged,[],'nothing is logged');
 } finally { await fake.close(); }
});

test('what an Agent learned is read: its learned Skills, and no mode, rule or lesson', async () => {
 const fake=await engineServing(company);
 try {
  setup(fake);
  profileOn(fake,companyProfile(company),{memory:{write_approval:true},skills:{write_approval:true}});
  profileOn(fake,agentProfile(writer),{memory:{write_approval:true}});
  profileOn(fake,space);
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap')],['hub-skill',skillMd('hub-skill')],['worked-skill',skillMd('worked-skill')],['mine',skillMd('mine')]]));
  fake.settings.skillProvenance.set(`${agentProfile(writer)}:hub-skill`,'hub');
  // The three `createdBy` cases (#2537): "agent" (the background review), "learn" (written while it worked), and a
  // Skill a person wrote or installed, which carries neither.
  fake.settings.learnedSkills.set(agentProfile(writer),new Set(['weekly-recap']));
  fake.settings.workedSkills.set(agentProfile(writer),new Set(['worked-skill']));
  const {db}=database();
  const read=await withDriver(DRIVER,driverAt(fake),()=>readCompanyLearning(db,{company}));
  assert.equal(read.state,'found',JSON.stringify(read));
  assert.deepEqual(read.agents.map(agent=>Object.keys(agent).sort()),[['id','learned','name'],['id','learned','name'],['id','learned','name']],'no Agent has a mode, even one whose profile holds an approval on');
  assert.ok(!fake.settings.managementRequests.some(request=>request.path.startsWith('/api/config')),'no profile\'s settings are read for the section');
  assert.deepEqual(read.agents.find(agent=>agent.id===writer).learned,[{name:'weekly-recap',description:'Writes the Friday recap.'},{name:'worked-skill',description:'Writes the Friday recap.'}],'the Skills the learning graph marks "agent" or "learn" are learned, and a person\'s or a hub\'s is not');
  assert.deepEqual(Object.keys(read).sort(),['agents','state'],'no rule and no lesson is read (#929)');
  // An Engine that cannot be read leaves the learned Skills unknown, never empty.
  const unread=await withDriver(DRIVER,{...driverAt(fake),read:async()=>({state:'unreachable',skills:null})},()=>withNoEngine(company,()=>readCompanyLearning(db,{company})));
  assert.deepEqual(unread.agents.map(agent=>[agent.name,agent.learned]),[['Lead',null],['Writer',null],['Helper',null]]);
  // What the database holds is read on its own, before the Engine (#898): the same Agents, and no Engine call.
  const asked=fake.settings.managementRequests.length;
  const stored=await withDriver(DRIVER,driverAt(fake),()=>readStoredLearning(db,{company}));
  assert.deepEqual(stored.agents.map(agent=>[agent.name,agent.learned]),[['Lead',null],['Writer',null],['Helper',null]]);
  assert.deepEqual(Object.keys(stored).sort(),['agents','state']);
  assert.equal(fake.settings.managementRequests.length,asked,'the Engine is not asked');
 } finally { await fake.close(); }
});
