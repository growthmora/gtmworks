import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { heldChanges } from './held-changes.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { sharedSpace } from '../lib/shared-skills.mjs';
import { changeAgentInstructions } from '../lib/agent-instructions.mjs';
import { changeCompanySkill, changeCompanySkillEnabled } from '../lib/company-skills.mjs';
import { installCompanySkillHub, updateCompanySkillHub, removeCompanySkillHub } from '../lib/company-skill-hub.mjs';

// #2538, the class of #1923: Hermes builds a session's system prompt once, the Agent's SOUL.md and its Skill index in it,
// and replays the stored prompt on every later turn until the profile's refresh epoch passes the session's
// (agent/prompt_refresh.py). Every save that changes that prompt (an Agent's instructions, a Skill switched on or off,
// written, installed, updated or removed) asks for the refresh, so the next message of a Conversation already open uses
// it. The fake Engine records each refresh the plugin was asked for; `conversation` below plays Hermes's replay on it.
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021'];
const hex=id=>id.replaceAll('-','');
const space=sharedSpace(company);
const agent=`ag-${hex(writer)}`;
const main=companyProfile(company);
const rows=[
 {agent:lead,name:'Lead',profile:main,main:true,own:true},
 {agent:writer,name:'Writer',profile:agent,main:false,own:true},
];
const ID='official/communication/one-three-one-rule';
const skillMd=(name,line='Do the thing.')=>`---\nname: ${name}\ndescription: Decision briefs.\n---\n\n${line}\n`;
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});

function engine(fake) {
 fake.settings.bundledPlugin=true;
 profileOn(fake,main); profileOn(fake,agent,{skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}}); profileOn(fake,space);
 fake.settings.profiles.get(agent).soul='Old instructions.';
 fake.settings.skills.set(agent,new Map([['recap',skillMd('recap')],['post-drafts',skillMd('post-drafts')]]));
 fake.settings.skills.set(space,new Map());
 fake.settings.skillsOff.add(`${agent}:post-drafts`);
 fake.settings.hubCatalogue.set(ID,{name:'one-three-one-rule',description:'Decision briefs.',source:'official',trust_level:'builtin',tags:[],
  text:skillMd('one-three-one-rule','Version one.'),files:[],verdict:'safe',policy:'allow',findings:[],version:1});
}
// A Conversation of the Writer's, open: the prompt Hermes stored when it started, replayed on each turn until a refresh
// asked since the session's own epoch makes the turn rebuild it from the profile as it is then.
function conversation(fake) {
 const built=()=>({instructions:fake.settings.profiles.get(agent).soul,
  skills:[...fake.settings.skills.get(agent).keys(),...fake.settings.skills.get(space).keys()].filter(name=>!fake.settings.skillsOff.has(`${agent}:${name}`)).sort()});
 const asked=()=>fake.settings.promptRefreshes.filter(reached=>reached.includes(agent)).length;
 let stored=built(), epoch=asked();
 return {nextTurn() { if(asked()>epoch) { stored=built(); epoch=asked(); } return stored; }};
}
function sessions(fake) {
 const changes=heldChanges({refuse:()=>null});
 const logs=[];
 const db={rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c)}],error:null};
  if(name==='company_app_agents') return {data:rows,error:null};
  if(name==='check_agent_owner_setting') return {data:null,error:null};
  if(name==='is_company_owner') return {data:true,error:null};
  if(name==='log_agent_instructions'||name==='log_skill_hub') { logs.push(name); return {data:null,error:null}; }
  return changes.rpc(name,args)||{data:null,error:{message:`unexpected ${name}`}};
 }};
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return db;
}

test('an open Conversation\'s next Turn carries the new instructions and a Skill switched on, without a new Conversation', async () => {
 const fake=await engineServing(company);
 try {
  engine(fake); const db=sessions(fake); const open=conversation(fake);
  assert.deepEqual(open.nextTurn(),{instructions:'Old instructions.',skills:['recap']});
  const changed=await changeAgentInstructions(db,{company,agent:writer,instructions:'New instructions.'});
  assert.equal(changed.state,'written'); assert.equal(changed.openKept,undefined);
  assert.equal((await changeCompanySkillEnabled(db,{company,agent:writer,name:'post-drafts',enabled:true})).state,'changed');
  assert.deepEqual(open.nextTurn(),{instructions:'New instructions.',skills:['post-drafts','recap']},'the same Conversation, no new one');
  // Switched off, the Skill is gone from the next Turn's index, not left listed for the Agent to reach for.
  assert.equal((await changeCompanySkillEnabled(db,{company,agent:writer,name:'post-drafts',enabled:false})).state,'changed');
  assert.deepEqual(open.nextTurn().skills,['recap']);
 } finally { await fake.close(); }
});

test('a Skill written into an Agent, and one installed, updated and removed from the hub, reach the next Turn of an open Conversation', async () => {
 const fake=await engineServing(company);
 try {
  engine(fake); const db=sessions(fake); const open=conversation(fake);
  const written=await changeCompanySkill(db,{company,agent:writer,content:skillMd('weekly-wrap')});
  assert.equal(written.state,'written'); assert.equal(written.openKept,undefined);
  assert.deepEqual(open.nextTurn().skills,['recap','weekly-wrap']);
  assert.equal((await installCompanySkillHub(db,{company,agent:writer,identifier:ID})).state,'installed');
  assert.deepEqual(open.nextTurn().skills,['one-three-one-rule','recap','weekly-wrap']);
  // The Company's own install is read by every Agent: a Conversation of the Writer's gets it too.
  assert.equal((await removeCompanySkillHub(db,{company,agent:writer,name:'one-three-one-rule'})).state,'removed');
  assert.deepEqual(open.nextTurn().skills,['recap','weekly-wrap'],'a Skill removed is not left in the index');
  assert.equal((await installCompanySkillHub(db,{company,agent:'company',identifier:ID})).state,'installed');
  assert.deepEqual(open.nextTurn().skills,['one-three-one-rule','recap','weekly-wrap']);
  const before=fake.settings.promptRefreshes.length;
  fake.settings.hubCatalogue.get(ID).version=2; fake.settings.hubCatalogue.get(ID).text=skillMd('one-three-one-rule','Version two.');
  assert.equal((await updateCompanySkillHub(db,{company,agent:'company',name:'one-three-one-rule'})).state,'updated');
  assert.equal(fake.settings.promptRefreshes.length,before+1,'the update asks too');
 } finally { await fake.close(); }
});

// A write the Engine acknowledged and could not read back is answered failed (#370), though it holds the Skill: the open
// Conversations are asked all the same, and the answer stays failed.
test('a Skill write the Engine acknowledged but could not read back still asks for the refresh', async () => {
 const fake=await engineServing(company);
 try {
  engine(fake); const db=sessions(fake);
  const {withDriver}=await import('./engine-records.mjs');
  const answer=await withDriver({write:'skills.write'},{write:async()=>({state:'failed',acknowledged:true})},()=>changeCompanySkill(db,{company,agent:writer,content:skillMd('weekly-wrap')}));
  assert.equal(answer.state,'failed');
  assert.equal(answer.openKept,undefined);
  assert.equal(fake.settings.promptRefreshes.length,1);
  const unsent=await withDriver({write:'skills.write'},{write:async()=>({state:'failed',unsent:true})},()=>changeCompanySkill(db,{company,agent:writer,content:skillMd('weekly-wrap')}));
  assert.equal(unsent.state,'failed');
  assert.equal(fake.settings.promptRefreshes.length,1,'a write that was never sent asks for nothing');
 } finally { await fake.close(); }
});

test('a save that changes nothing in the Engine asks for no refresh', async () => {
 const fake=await engineServing(company);
 try {
  engine(fake); const db=sessions(fake);
  assert.equal((await changeCompanySkillEnabled(db,{company,agent:writer,name:'no-such-skill',enabled:true})).state,'failed');
  assert.equal((await changeCompanySkill(db,{company,agent:writer,content:'no header'})).state,'invalid');
  assert.equal((await installCompanySkillHub(db,{company,agent:writer,identifier:'not a hub identifier'})).state,'invalid');
  assert.equal((await changeAgentInstructions(db,{company,agent:writer,instructions:7})).state,'invalid');
  assert.deepEqual(fake.settings.promptRefreshes,[]);
 } finally { await fake.close(); }
});

test('a refresh that cannot be asked leaves each save written and says the change reaches new Conversations only', async () => {
 for(const [broken,why] of [['failed','the Engine fails it'],['missing','an older plugin has no route']]) {
  const fake=await engineServing(company);
  try {
   engine(fake); const db=sessions(fake); const open=conversation(fake);
   if(broken==='failed') fake.settings.promptRefreshFail=true; else fake.settings.bundledPlugin=false;
   const instructions=await changeAgentInstructions(db,{company,agent:writer,instructions:'New instructions.'});
   assert.deepEqual([instructions.state,instructions.openKept],['written',true],why);
   assert.equal(fake.settings.profiles.get(agent).soul.startsWith('New instructions.'),true,'the instructions stand');
   const switched=await changeCompanySkillEnabled(db,{company,agent:writer,name:'post-drafts',enabled:true});
   assert.deepEqual([switched.state,switched.openKept],['changed',true],why);
   assert.equal(fake.settings.skillsOff.has(`${agent}:post-drafts`),false,'the switch stands');
   const wrote=await changeCompanySkill(db,{company,agent:writer,content:skillMd('weekly-wrap')});
   assert.deepEqual([wrote.state,wrote.openKept],['written',true],why);
   if(broken==='failed') {
    const installed=await installCompanySkillHub(db,{company,agent:writer,identifier:ID});
    assert.deepEqual([installed.state,installed.openKept,installed.logged],['installed',true,true],why);
    assert.deepEqual(await removeCompanySkillHub(db,{company,agent:writer,name:'one-three-one-rule'}),{state:'removed',name:'one-three-one-rule',logged:true,openKept:true});
   }
   // The open Conversation keeps what it had; a new one reads the change.
   assert.deepEqual(open.nextTurn(),{instructions:'Old instructions.',skills:['recap']});
  } finally { await fake.close(); }
 }
});

test('the words for a save whose open Conversations could not be asked are in both languages', async () => {
 const {readFileSync}=await import('node:fs');
 for(const language of ['en','ar']) {
  const skills=JSON.parse(readFileSync(`lib/messages/skills.${language}.json`,'utf8'));
  for(const key of ['skillSavedOpenKept','hubInstalledOpenKept','hubUpdatedOpenKept','hubRemovedOpenKept']) assert.match(skills[key],/\{\d\}/,`${language} ${key}`);
  const agentWords=JSON.parse(readFileSync(`lib/messages/areas/settings-agent.${language}.json`,'utf8'));
  assert.match(agentWords.settingsSavedOpenKept,/\{0\}/,`${language} settingsSavedOpenKept`);
 }
});
