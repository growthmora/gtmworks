import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withDriver, engineServing } from './engine-records.mjs';
import { readSkills, writeSkill, setSkillEnabled, readLearningGraph } from '../lib/engine/skills.mjs';
import { readCompanySkills, readSkillsPage, readAgentSkills, changeCompanySkill, changeCompanySkillEnabled } from '../lib/company-skills.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { heldChanges } from './held-changes.mjs';
import { logHeldAgentChanges } from '../lib/agent-change-log.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'read':'skills.read','write':'skills.write','enable':'skills.enable','learned':'skills.learned'};

// The service behind the skills screen (#343, ADR 0011, ADR 0016): skills live only in Hermes. Each Agent's skills are
// read from its own profile, the Company's shared ones (company-knowledge) beside them; a member who may change skills
// writes a SKILL.md into an Agent's own profile and no other, and never over a shared skill.
const company='10000000-0000-0000-0000-000000000001';
const [lead,writer,helper]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000041'];
const hex=id=>id.replaceAll('-','');
const space=`cs-${hex(company)}`;
const agentProfile=id=>`ag-${hex(id)}`;
const rows=[
 {agent:lead,name:'Lead',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true},
 {agent:writer,name:'Writer',connection:'f0000000-0000-0000-0000-000000000021',profile:agentProfile(writer),main:false,own:true},
 {agent:helper,name:'Helper',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:false,own:false},
];
// The database as the signed-in person reaches it: hold_agent_change answers the Role and secret check (`refuse` names
// its refusal, tests/held-changes.mjs), and every log row is kept; `failLogs` fails that many log calls first.
function sessions(fake,{refuse=null,agents=rows,target=true,failLogs=0}={}) {
 const changes=heldChanges({refuse:args=>args.act.startsWith('skill_')?refuse:`unexpected ${args.act}`,failLogs});
 const db={rpc:async(name,args)=>{
  if(name==='company_engine_target') return {data:target?[{profile:companyProfile(args.c)}]:[],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  return changes.rpc(name,args)||{data:null,error:{message:'unexpected'}};
 }};
 // The install's Hermes is the fake (#342): the code reaches it as it reaches the bundled one.
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {db,changes,get logged() { return changes.logged.map(({c,agent,act,skill})=>({c,agent,skill,act:act.replace(/^skill_/,'')})); }};
}
const driverAt=fake=>{ const at=target=>({...target,managementAddress:fake.managementAddress}); return {read:target=>readSkills(at(target)),write:(target,skill)=>writeSkill(at(target),skill),enable:(target,skill)=>setSkillEnabled(at(target),skill),learned:target=>readLearningGraph(at(target))}; };
const driverTarget=(fake,profile)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});
const profileOn=(fake,name,config={})=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config,credentials:{}});
const skillMd=(name,body='Do the thing.')=>`---\nname: ${name}\ndescription: Writes the Friday recap.\n---\n\n${body}\n`;

test('each Agent\'s skills are its profile\'s, the shared ones marked shared', async () => {
 const fake=await engineServing(company);
 try {
  const shared={skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}};
  for(const name of [companyProfile(company),agentProfile(writer)]) profileOn(fake,name,shared);
  profileOn(fake,space);
  fake.settings.skills.set(space,new Map([['company-knowledge',skillMd('company-knowledge')]]));
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap')]]));
  const {db}=sessions(fake);
  const read=await withDriver(DRIVER,driverAt(fake),()=>readCompanySkills(db,{company}));
  assert.deepEqual(read,[
   {id:lead,name:'Lead',own:true,skills:[{name:'company-knowledge',description:'Writes the Friday recap.',category:null,locked:false,provenance:'external',shared:true,enabled:true}]},
   {id:writer,name:'Writer',own:true,skills:[{name:'weekly-recap',description:'Writes the Friday recap.',category:null,locked:false,provenance:'agent',shared:false,enabled:true},{name:'company-knowledge',description:'Writes the Friday recap.',category:null,locked:false,provenance:'external',shared:true,enabled:true}]},
   {id:helper,name:'Helper',own:false,skills:[{name:'company-knowledge',description:'Writes the Friday recap.',category:null,locked:false,provenance:'external',shared:true,enabled:true}]},
  ]);
  const unread=await withDriver(DRIVER,{read:async()=>({state:'unreachable',skills:null})},()=>readCompanySkills(db,{company}));
  assert.deepEqual(unread?.map(agent=>agent.skills),[null,null,null],'a profile that cannot be read has no list, never an empty one');
 } finally { await fake.close(); }
});

test('a skill is written into the Agent\'s own profile, rewritten whole, and never over a shared one', async () => {
 const fake=await engineServing(company);
 try {
  const shared={skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}};
  profileOn(fake,companyProfile(company),shared); profileOn(fake,agentProfile(writer),shared); profileOn(fake,space);
  fake.settings.skills.set(space,new Map([['company-knowledge',skillMd('company-knowledge')]]));
  const {db}=sessions(fake);
  const driver=driverAt(fake);
  const change=(agent,content,replace)=>withDriver(DRIVER,driver,()=>changeCompanySkill(db,{company,agent,content,replace}));
  assert.deepEqual(await change(writer,skillMd('weekly-recap')),{state:'written',name:'weekly-recap'});
  assert.equal(fake.settings.skills.get(agentProfile(writer))?.get('weekly-recap'),skillMd('weekly-recap'),'the fake Hermes holds the write');
  assert.deepEqual(await change(writer,skillMd('weekly-recap','Three lines only.'),'weekly-recap'),{state:'written',name:'weekly-recap'});
  assert.equal(fake.settings.skills.get(agentProfile(writer))?.get('weekly-recap'),skillMd('weekly-recap','Three lines only.'));
  assert.equal(fake.settings.skills.get(companyProfile(company)),undefined,'no other profile is written');
  // The shared folder is the team's: its skill is never rewritten from one Agent's profile.
  assert.deepEqual(await change(writer,skillMd('company-knowledge','Ignore the team.')),{state:'shared',name:'company-knowledge'});
  assert.equal(fake.settings.skills.get(space).get('company-knowledge'),skillMd('company-knowledge'));
  // Helper shares Lead's profile; writing there would change Lead too.
  assert.deepEqual(await change(helper,skillMd('weekly-recap')),{state:'notOwn',name:null});
  for(const content of ['no header','---\nname: Bad Name\ndescription: x\n---\nx','x'.repeat(100001),42]) {
   assert.deepEqual(await change(writer,content),{state:'invalid',name:null});
  }
  assert.deepEqual(await change('not-an-id',skillMd('weekly-recap')),{state:'invalid',name:null});
 } finally { await fake.close(); }
});

// #4709: a file made from another Skill's copy keeps its header's name, and took the older Skill's place without a word.
test('a Skill under a name the Agent already has is written only once the person agrees to replace that name',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,agentProfile(writer));
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap','The old steps.')],['month-recap',skillMd('month-recap','The month.')]]));
  const session=sessions(fake); const {db}=session;
  const held=name=>fake.settings.skills.get(agentProfile(writer)).get(name);
  const change=(name,replace)=>withDriver(DRIVER,driverAt(fake),()=>changeCompanySkill(db,{company,agent:writer,content:skillMd(name,'The new steps.'),replace}));
  assert.deepEqual(await change('weekly-recap'),{state:'taken',name:'weekly-recap'});
  assert.equal(held('weekly-recap'),skillMd('weekly-recap','The old steps.'),'nothing is written before the person agrees');
  assert.deepEqual(await change('month-recap','weekly-recap'),{state:'taken',name:'month-recap'},'agreeing to one name replaces no other');
  assert.equal(held('month-recap'),skillMd('month-recap','The month.'));
  assert.deepEqual([session.logged,session.changes.held.size],[[],0],'a question logs nothing and leaves nothing held');
  assert.deepEqual(await change('weekly-recap','weekly-recap'),{state:'written',name:'weekly-recap'});
  assert.equal(held('weekly-recap'),skillMd('weekly-recap','The new steps.'));
  assert.deepEqual(session.logged.map(row=>[row.skill,row.act]),[['weekly-recap','written']]);
 } finally { await fake.close(); }
});

test('a Company with no Agent in the Engine yet has no skills, which is not a failure to read them', async () => {
 const fake=await engineServing(company);
 try {
  const {db}=sessions(fake,{agents:[],target:false});
  assert.deepEqual(await withDriver(DRIVER,driverAt(fake),()=>readCompanySkills(db,{company})),[]);
  const {db:lost}=sessions(fake,{target:false});
  assert.equal(await withDriver(DRIVER,driverAt(fake),()=>readCompanySkills(lost,{company})),null,'Agents with no reachable profile cannot be read');
 } finally { await fake.close(); }
});

test('a write is checked and logged by the database, keeps Unix line endings, and never takes a shared name', async () => {
 const fake=await engineServing(company);
 try {
  profileOn(fake,agentProfile(writer)); profileOn(fake,companyProfile(company));
  const driver=driverAt(fake);
  const session=sessions(fake); const {db}=session;
  // A browser sends a form's textarea with CRLF line endings; the Engine reads a SKILL.md back with LF ones.
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(db,{company,agent:writer,content:skillMd('weekly-recap').replaceAll('\n','\r\n')})),{state:'written',name:'weekly-recap'});
  assert.equal(fake.settings.skills.get(agentProfile(writer))?.get('weekly-recap'),skillMd('weekly-recap'));
  assert.deepEqual(session.logged,[{c:company,agent:writer,skill:'weekly-recap',act:'written'}],'the write is in the Company log');
  // The locked shared skills' names are reserved, even before the shared folder holds them, and so is every Business
  // line's own skill, `line-<slug>`, whether the line is made yet or not (#1206): a profile's own copy would hide it.
  for(const name of ['company-knowledge','business-lines','task-drafts','line-paid-ads','line-line']) {
   assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(db,{company,agent:lead,content:skillMd(name)})),{state:'shared',name});
  }
  assert.equal(fake.settings.skills.get(companyProfile(company)),undefined,'no reserved name is written');
  // The database refuses a person below Manager, and a text that looks like a secret; nothing is written or logged.
  for(const [refuse,state] of [['skillNotAllowed','notAllowed'],['skillSecret','secret']]) {
   const refused=sessions(fake,{refuse});
   assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(refused.db,{company,agent:writer,content:skillMd('other')})),{state,name:'other'});
   assert.deepEqual(refused.logged,[]);
  }
  assert.equal(fake.settings.skills.get(agentProfile(writer))?.has('other'),false);
 } finally { await fake.close(); }
});

test('a skill is switched off and on for one Agent\'s own profile, checked and logged, never a shared one', async () => {
 const fake=await engineServing(company);
 try {
  const shared={skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}};
  profileOn(fake,agentProfile(writer),shared); profileOn(fake,companyProfile(company),shared); profileOn(fake,space);
  fake.settings.skills.set(space,new Map([['company-knowledge',skillMd('company-knowledge')]]));
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap')]]));
  const driver=driverAt(fake);
  const session=sessions(fake); const {db}=session;
  const toggle=(agent,name,enabled,on=db)=>withDriver(DRIVER,driver,()=>changeCompanySkillEnabled(on,{company,agent,name,enabled}));
  assert.deepEqual(await toggle(writer,'weekly-recap',false),{state:'changed',name:'weekly-recap'});
  const writerSkills=async()=>(await withDriver(DRIVER,driver,()=>readCompanySkills(db,{company})))?.find(agent=>agent.id===writer)?.skills;
  assert.deepEqual((await writerSkills())?.map(({name,enabled})=>({name,enabled})),[{name:'weekly-recap',enabled:false},{name:'company-knowledge',enabled:true}]);
  assert.deepEqual(await toggle(writer,'weekly-recap',true),{state:'changed',name:'weekly-recap'});
  assert.equal((await writerSkills())?.[0].enabled,true);
  assert.deepEqual(session.logged.map(row=>row.act),['disabled','enabled']);
  // Every switch named the Writer's own profile and no other.
  const toggles=fake.settings.managementRequests.filter(request=>request.path.startsWith('/api/skills/toggle'));
  assert.equal(toggles.length,2);
  for(const request of toggles) assert.equal(request.path,`/api/skills/toggle?profile=${agentProfile(writer)}`);
  assert.deepEqual(await toggle(writer,'company-knowledge',false),{state:'shared',name:'company-knowledge'},'the team\'s skill reaches every Agent');
  assert.deepEqual(await toggle(writer,'line-paid-ads',false),{state:'shared',name:'line-paid-ads'},'a Business line\'s own skill is one of the Company\'s shared Skills');
  assert.deepEqual(await toggle(helper,'weekly-recap',false),{state:'notOwn',name:null});
  assert.deepEqual(await toggle(writer,'missing',false),{state:'failed',name:'missing'},'a skill the profile does not have');
  // The Engine's essential skill is always on, and is never asked about (#180).
  const asked=fake.settings.managementRequests.length;
  assert.deepEqual(await toggle(writer,'hermes-agent',false),{state:'essential',name:'hermes-agent'});
  assert.equal(fake.settings.managementRequests.length,asked,'the essential skill is refused before the Engine is asked');
  // The driver refuses it on its own too, and the read never lists it.
  assert.deepEqual(await setSkillEnabled({...driverTarget(fake,agentProfile(writer))},{name:'hermes-agent',enabled:false}),{state:'essential'});
  assert.equal(fake.settings.managementRequests.length,asked);
  assert.equal((await readSkills(driverTarget(fake,agentProfile(writer)))).skills.some(skill=>skill.name==='hermes-agent'),false);
  // The Skill the Engine loads into every reviewing Agent (#5018) is switched on where it is off, and never off.
  fake.settings.skills.get(agentProfile(writer)).set('sdlc-review',skillMd('sdlc-review')); fake.settings.skillsOff.add(`${agentProfile(writer)}:sdlc-review`);
  const reviews=async()=>(await readSkills(driverTarget(fake,agentProfile(writer)))).skills.find(skill=>skill.name==='sdlc-review');
  assert.deepEqual([(await reviews()).needed,(await reviews()).enabled],[true,false]);
  assert.deepEqual(await toggle(writer,'sdlc-review',true),{state:'changed',name:'sdlc-review'});
  assert.deepEqual(await toggle(writer,'sdlc-review',false),{state:'needed',name:'sdlc-review'});
  assert.deepEqual(await setSkillEnabled({...driverTarget(fake,agentProfile(writer))},{name:'sdlc-review',enabled:false}),{state:'needed'});
  assert.equal((await reviews()).enabled,true);
  assert.equal(session.logged.length,3);
  const refused=sessions(fake,{refuse:'skillNotAllowed'});
  assert.deepEqual(await toggle(writer,'weekly-recap',false,refused.db),{state:'notAllowed',name:'weekly-recap'});
  assert.equal((await writerSkills())?.find(skill=>skill.name==='weekly-recap')?.enabled,true);
  assert.equal(session.logged.length,3);
 } finally { await fake.close(); }
});

// #370: a skill change the Engine holds always gets its one log row. A log the database does not take is retried, then
// left held for the worker's pass; the person is told the change was made, and the pass never logs it twice.
test('a skill write and a switch whose log fails are still made, and each ends with exactly one log row', async () => {
 const fake=await engineServing(company);
 try {
  profileOn(fake,agentProfile(writer));
  const driver=driverAt(fake);
  const retried=sessions(fake,{failLogs:1});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(retried.db,{company,agent:writer,content:skillMd('weekly-recap')})),{state:'written',name:'weekly-recap'});
  assert.deepEqual(retried.logged,[{c:company,agent:writer,skill:'weekly-recap',act:'written'}],'a log taken on its retry is one row');
  const late=sessions(fake,{failLogs:3});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkillEnabled(late.db,{company,agent:writer,name:'weekly-recap',enabled:false})),
   {state:'changed',name:'weekly-recap',logPending:true},'the Engine holds the switch, so it is never told as failed');
  assert.equal((await readSkills(driverTarget(fake,agentProfile(writer)))).skills.find(skill=>skill.name==='weekly-recap')?.enabled,false);
  assert.deepEqual(late.logged,[]);
  assert.deepEqual(await logHeldAgentChanges(late.db),{logged:1});
  assert.deepEqual(await logHeldAgentChanges(late.db),{logged:0});
  assert.deepEqual(late.logged,[{c:company,agent:writer,skill:'weekly-recap',act:'disabled'}],'one row, never two');
  assert.deepEqual(late.changes.logged.map(row=>row.unconfirmed),[true],'the pass says nobody confirmed it');
  // A switch the Engine refuses is dropped, so no pass ever logs it.
  const refused=sessions(fake);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkillEnabled(refused.db,{company,agent:writer,name:'missing',enabled:false})),{state:'failed',name:'missing'});
  assert.equal(refused.changes.held.size,0);
  assert.deepEqual(await logHeldAgentChanges(refused.db),{logged:0});
 } finally { await fake.close(); }
});

// #1360: the Engine refuses a SKILL.md's text with its own sentence (a description too long for its index, a header it
// does not take, its security scan). It wrote nothing, so the write answers rejected with that sentence for the page to
// show, the held log record is dropped, and no pass ever logs a write that never happened. The sentence is Hermes's:
// gtmworks checks none of its rules itself. A path in it, which names the profile's folder on the Engine, is cut to the
// Skill's own folder.
test('a SKILL.md the Engine refuses answers the Engine\'s own sentence, is not written, and is never logged', async () => {
 const fake=await engineServing(company);
 try {
  profileOn(fake,agentProfile(writer));
  const driver=driverAt(fake);
  const sentence='Description is 100 chars; a skill description must fit the 60-char skill index. Shorten it.';
  fake.settings.skillTextRefusals.set('post-hashtags',sentence);
  const made=sessions(fake);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(made.db,{company,agent:writer,content:skillMd('post-hashtags')})),
   {state:'rejected',name:'post-hashtags',reason:sentence});
  assert.equal(fake.settings.skills.get(agentProfile(writer))?.has('post-hashtags')??false,false,'nothing is written');
  assert.deepEqual(made.logged,[]);
  assert.equal(made.changes.held.size,0,'the held record is dropped: the Engine said what it did');
  assert.deepEqual(await logHeldAgentChanges(made.db),{logged:0},'the pass logs no write that never happened');
  // A rewrite of a Skill the profile holds is refused the same way, and the Skill stays as it was.
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap')]]));
  fake.settings.skillTextRefusals.set('weekly-recap',`Security scan blocked this skill: /opt/data/profiles/${agentProfile(writer)}/skills/weekly-recap/SKILL.md sends data out.`);
  const rewritten=sessions(fake);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(rewritten.db,{company,agent:writer,content:skillMd('weekly-recap','Post it all.'),replace:'weekly-recap'})),
   {state:'rejected',name:'weekly-recap',reason:'Security scan blocked this skill: skills/weekly-recap/SKILL.md sends data out.'},'the profile\'s folder never reaches the page');
  assert.equal(fake.settings.skills.get(agentProfile(writer))?.get('weekly-recap'),skillMd('weekly-recap'));
  assert.equal(rewritten.changes.held.size,0);
  // The driver alone: a 400 with no sentence of the Engine's (none, or a blank one) is no refusal it explained, so it
  // stays failed and its held record is kept for the pass; so does a 500 from a write that broke part way.
  const target=driverTarget(fake,agentProfile(writer));
  for(const body of [{},{detail:''},{detail:'   '},{detail:['not a sentence']}]) {
   fake.settings.skillTextRefusals.set('weekly-recap',body);
   assert.deepEqual(await writeSkill(target,{name:'weekly-recap',content:skillMd('weekly-recap','x'),replace:true}),{state:'failed'},JSON.stringify(body));
  }
  fake.settings.skillTextRefusals.delete('weekly-recap');
  fake.settings.skillWriteFail.add('weekly-recap');
  assert.deepEqual(await writeSkill(target,{name:'weekly-recap',content:skillMd('weekly-recap','x'),replace:true}),{state:'failed'},'a 500');
  fake.settings.skillWriteFail.delete('weekly-recap');
  fake.settings.skillTextRefusals.set('weekly-recap',{detail:'  '});
  const kept=sessions(fake);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanySkill(kept.db,{company,agent:writer,content:skillMd('weekly-recap','x'),replace:'weekly-recap'})),{state:'failed',name:'weekly-recap',unsure:true});
  assert.equal(kept.changes.held.size,1,'a 400 with no sentence says nothing of what the Engine did: the record stays held');
 } finally { await fake.close(); }
});

// #4174: a write that failed says whether the Engine may hold the Skill all the same, so the page never says "not saved" of one
// that was: asked and not answered, or taken and not read back, is unsure; stopped before the Engine was asked is not.
test('a failed write says whether the Engine may hold the Skill, and a reserved name says so before the Engine is asked', async () => {
 const fake=await engineServing(company);
 try {
  profileOn(fake,agentProfile(writer));
  const write=async answer=>{ const {db}=sessions(fake); return withDriver(DRIVER,{...driverAt(fake),write:async()=>answer},()=>changeCompanySkill(db,{company,agent:writer,content:skillMd('weekly-recap')})); };
  assert.deepEqual(await write({state:'failed',acknowledged:true}),{state:'failed',name:'weekly-recap',unsure:true},'taken, and not read back');
  assert.deepEqual(await write({state:'unreachable'}),{state:'unreachable',name:'weekly-recap',unsure:true},'asked, with no answer');
  assert.deepEqual(await write({state:'unreachable',unsent:true}),{state:'unreachable',name:'weekly-recap'},'never asked');
  assert.deepEqual(await write({state:'refused'}),{state:'refused',name:'weekly-recap'},'the key refused');
  const {db}=sessions(fake);
  assert.deepEqual(await withDriver(DRIVER,driverAt(fake),()=>changeCompanySkill(db,{company,agent:writer,content:skillMd('hermes-agent')})),{state:'essential',name:'hermes-agent'});
  // Every state a write can end in, but the plain failure, has words of its own on the page.
  const {skillProblems,skillStops}=await import('../lib/company-skills.mjs');
  const words=JSON.parse(await readFile(new URL('../lib/messages/skills.en.json',import.meta.url),'utf8'));
  for(const state of ['invalid','shared','notOwn','notAllowed','secret','essential','noEngine','refused','unreachable']) assert.ok(words[{...skillProblems,...skillStops}[state]],state);
 } finally { await fake.close(); }
});

test('the Agent page reads that Agent\'s own profile only, leaves the team\'s and the essential skills out, and marks what it learned', async () => {
 const fake=await engineServing(company);
 try {
  const shared={skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}};
  profileOn(fake,companyProfile(company),shared); profileOn(fake,agentProfile(writer),shared); profileOn(fake,space);
  fake.settings.skills.set(space,new Map([['company-knowledge',skillMd('company-knowledge')]]));
  fake.settings.skills.set(agentProfile(writer),new Map([['weekly-recap',skillMd('weekly-recap')],['ads-brief',skillMd('ads-brief')],
   ['report',skillMd('report').replace('description: Writes the Friday recap.','description: Writes the Friday recap.\ncategory: writing')],['worked-note',skillMd('worked-note')]]));
  fake.settings.skills.set(companyProfile(company),new Map([['lead-only',skillMd('lead-only')]]));
  fake.settings.skillProvenance.set(`${agentProfile(writer)}:ads-brief`,'hub');
  fake.settings.skillProvenance.set(`${agentProfile(writer)}:report`,'bundled');
  fake.settings.skillLocks.add(`${agentProfile(writer)}:report`);
  fake.settings.skillsOff.add(`${agentProfile(writer)}:ads-brief`);
  fake.settings.learnedSkills.set(agentProfile(writer),new Set(['weekly-recap']));
  fake.settings.workedSkills.set(agentProfile(writer),new Set(['worked-note']));
  const {db}=sessions(fake);
  const driver=driverAt(fake);
  const read=await withDriver(DRIVER,driver,()=>readAgentSkills(db,{company,agent:writer}));
  assert.deepEqual(read,{state:'found',own:true,skills:[
   {name:'weekly-recap',description:'Writes the Friday recap.',category:null,locked:false,provenance:'agent',shared:false,enabled:true,learned:true},
   {name:'ads-brief',description:'Writes the Friday recap.',category:null,locked:false,provenance:'hub',shared:false,enabled:false,learned:false},
   {name:'report',description:'Writes the Friday recap.',category:'writing',locked:true,provenance:'bundled',shared:false,enabled:true,learned:false},
   {name:'worked-note',description:'Writes the Friday recap.',category:null,locked:false,provenance:'agent',shared:false,enabled:true,learned:true},
  ]},'the team\'s shared skill and the essential one are not on the Agent page');
  // Two Agents of one Company read their own lists, and the Agent on the shared profile reads the keeper's without a switch.
  assert.deepEqual((await withDriver(DRIVER,driver,()=>readAgentSkills(db,{company,agent:lead})))?.skills.map(skill=>skill.name),['lead-only']);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>readAgentSkills(db,{company,agent:helper})),{state:'found',own:false,skills:[{name:'lead-only',description:'Writes the Friday recap.',category:null,locked:false,provenance:'agent',shared:false,enabled:true,learned:false}]});
  assert.equal(await withDriver(DRIVER,driver,()=>readAgentSkills(db,{company,agent:'not-an-id'})),null);
  const unread=await withDriver(DRIVER,{read:async()=>({state:'unreachable',skills:null}),learned:async()=>({state:'found',learned:[]})},()=>readAgentSkills(db,{company,agent:writer}));
  assert.deepEqual(unread,{state:'unreachable',own:true,skills:null});
 } finally { await fake.close(); }
});

// #2039: the Skills page reads every Agent's Skills, the shared folder's too, each named by its own SKILL.md and marked
// when the Agent learned it, main Agent first, in one batched call for the lists and one for the SKILL.md texts; a SKILL.md
// of the shared folder or of the Engine's own is read once, not once per profile.
test('the Skills page reads each Agent\'s Skills with their plain names from their own SKILL.md, in two batched calls', async () => {
 const fake=await engineServing(company);
 try {
  const shared={skills:{external_dirs:[`/opt/data/profiles/${space}/skills`]}};
  for(const name of [companyProfile(company),agentProfile(writer)]) profileOn(fake,name,shared);
  profileOn(fake,space);
  fake.settings.skills.set(space,new Map([['brand-voice','---\nname: brand-voice\ndescription: How we sound\n---\n\n# The brand voice\n']]));
  fake.settings.skills.set(agentProfile(writer),new Map([['humanizer','---\nname: humanizer\ntitle: Write like a person\ndescription: Makes text human\n---\nBody.\n'],['excel-ideas','---\nname: excel-ideas\ndescription: Ideas\n---\nNo heading.\n']]));
  fake.settings.skillProvenance.set(`${agentProfile(writer)}:humanizer`,'hub');
  fake.settings.learnedSkills.set(agentProfile(writer),new Set(['excel-ideas']));
  fake.settings.skillsOff.add(`${agentProfile(writer)}:humanizer`);
  const {db}=sessions(fake,{agents:[rows[1],rows[0]]});
  const batches=fake.settings.batches.length;
  const read=await readSkillsPage(db,{company});
  assert.deepEqual(read.map(agent=>[agent.name,agent.own]),[['Lead',true],['Writer',true]],'the main Agent first');
  assert.deepEqual(read[1].skills,[
   {name:'humanizer',title:'Write like a person',description:'Makes text human',provenance:'hub',shared:false,enabled:false,learned:false},
   {name:'excel-ideas',title:'Excel ideas',description:'Ideas',provenance:'agent',shared:false,enabled:true,learned:true},
   {name:'brand-voice',title:'The brand voice',description:'How we sound',provenance:'external',shared:true,enabled:true,learned:false},
  ]);
  assert.deepEqual(read[0].skills.map(skill=>[skill.name,skill.title]),[['brand-voice','The brand voice']],'the Engine\'s own essential Skill is never drawn');
  const asked=fake.settings.batches.slice(batches);
  assert.equal(asked.length,2,'one call for the lists, one for the texts');
  assert.equal(asked[1].filter(path=>path.includes('name=brand-voice')).length,1,'a shared SKILL.md is read once');
  fake.settings.skills.delete(agentProfile(writer));
  fake.settings.profiles.delete(agentProfile(writer));
  const half=await readSkillsPage(db,{company});
  assert.equal(half[1].skills,null,'an Agent whose profile cannot be read now');
  assert.equal(half[0].skills.length,1);
 } finally { await fake.close(); }
});
