import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withDriver, engineServing } from './engine-records.mjs';
import { readSkills } from '../lib/engine/skills.mjs';
import { readAppSkills } from '../lib/app-skills.mjs';
import { skillsReaching } from '../lib/skills-reaching.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// What the Connect apps search says when no App matches (#2515): the Skills the reader's Agents have on, read from each
// profile in the Engine, and the match of what was typed against their names and descriptions.
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,hidden]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000031'];
const hex=id=>id.replaceAll('-','');
const agentProfile=id=>`ag-${hex(id)}`;
const rows=[
 {agent:lead,name:'Lead',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:writer,name:'Writer',connection:'f0000000-0000-0000-0000-000000000021',profile:agentProfile(writer),main:false,own:true},
];
const skillMd=(name,description)=>`---\nname: ${name}\ndescription: ${description}\n---\n\nDo the thing.\n`;
const workspace='Gmail, Calendar, Drive, Docs, Sheets via gws CLI or Python';
const sessions=(fake,agents=rows)=>{
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {rpc:async name=>name==='company_engine_target'?{data:[{profile:companyProfile(company)}],error:null}:name==='company_app_agents'?{data:agents,error:null}:{data:null,error:{message:'unexpected'}}};
};
const driverAt=fake=>({read:target=>readSkills({...target,managementAddress:fake.managementAddress})});
const profileOn=(fake,name)=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});

test('the Skills each Agent the reader sees has on are read from its profile with only name and description, and an Agent the reader does not see is left out', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer),agentProfile(hidden)]) profileOn(fake,name);
  fake.settings.skills.set(companyProfile(company),new Map([['google-workspace',skillMd('google-workspace',workspace)],['paused',skillMd('paused','Gmail too')]]));
  fake.settings.skills.set(agentProfile(writer),new Map([['google-workspace',skillMd('google-workspace',workspace)]]));
  fake.settings.skills.set(agentProfile(hidden),new Map([['secret-gmail',skillMd('secret-gmail','Reads the private Gmail')]]));
  fake.settings.skillsOff.add(`${companyProfile(company)}:paused`);
  const read=await withDriver({read:'skills.read'},driverAt(fake),()=>readAppSkills(sessions(fake),{company}));
  assert.deepEqual(read,{state:'found',agents:[
   {id:lead,name:'Lead',skills:[{name:'google-workspace',description:workspace,shared:false}]},
   {id:writer,name:'Writer',skills:[{name:'google-workspace',description:workspace,shared:false}]},
  ]},'a Skill switched off does not reach anything, and the hidden Agent\'s Skill is not read');
  const unread=await withDriver({read:'skills.read'},{read:async()=>({state:'unreachable',skills:null})},()=>readAppSkills(sessions(fake),{company}));
  assert.deepEqual(unread.agents.map(agent=>agent.skills),[null,null],'a profile that cannot be read has no list, never an empty one');
  const lost=await readAppSkills({rpc:async()=>{ throw new Error('down'); }},{company});
  assert.deepEqual(lost,{state:'failed',agents:null});
 } finally { await fake.close(); }
});

test('a search finds a Skill by its name or its description, once, with every Agent that has it', () => {
 const agents=[
  {id:lead,name:'Lead',skills:[{name:'google-workspace',description:workspace,shared:false},{name:'xurl',description:'X/Twitter posting, DM',shared:false},{name:'company-knowledge',description:'What the whole team shares.',shared:true}]},
  {id:writer,name:'Writer',skills:[{name:'google-workspace',description:workspace,shared:false},{name:'company-knowledge',description:'What the whole team shares.',shared:true}]},
  {id:hidden,name:'Unread',skills:null},
 ];
 const names=query=>skillsReaching(agents,query).map(skill=>skill.name);
 assert.deepEqual(skillsReaching(agents,'gmail'),[{name:'google-workspace',description:workspace,shared:false,agents:[{id:lead,name:'Lead'},{id:writer,name:'Writer'}]}]);
 assert.deepEqual(names('SHEETS'),['google-workspace']);
 assert.deepEqual(names('google workspace'),['google-workspace'],'a name\'s dashes read as spaces');
 assert.deepEqual(names('google-workspace'),['google-workspace']);
 assert.deepEqual(names('twitter'),['xurl']);
 assert.deepEqual(names('whatsapp'),[]);
 assert.deepEqual(skillsReaching(agents,'team shares'),[{name:'company-knowledge',description:'What the whole team shares.',shared:true,agents:[{id:lead,name:'Lead'},{id:writer,name:'Writer'}]}],'a shared Skill is marked shared');
 assert.deepEqual(names('  '),[],'nothing typed matches nothing');
 assert.deepEqual(skillsReaching([{id:lead,name:'Lead',skills:[{name:'صور',description:'تصميم الإعلانات بالإنجليزي',shared:false}]}],'الاعلانات').map(skill=>skill.name),['صور'],'Arabic is folded as the App search folds it');
});
