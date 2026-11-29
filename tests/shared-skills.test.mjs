import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { provideSharedSpace as provideCompanySharedSpace, sharedSpace } from '../lib/shared-skills.mjs';
import { knowledgeSkill, readKnowledge, saveKnowledge } from '../lib/company-knowledge-skill.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { provideSharedSpace, provideCompanySpace, writeSharedSkill, releaseSharedSkill } from '../lib/engine/skills.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// One shared Skills folder per Company (#122, ADR 0016): its shared space is made once, with the Company knowledge
// "company-knowledge" (#344) empty and locked there, and every profile of the Company reads it through what is written
// into the profile once as it is made (#1057, spec #1054): the one line that reads the folder and the profile's own lock
// on the Skill. No worker pass writes or checks any of it later.
const [rs,aleem]=['10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003'];
const hex=id=>id.replaceAll('-','');
const space=company=>`cs-${hex(company)}`;
const folder=company=>`/opt/data/profiles/${space(company)}/skills`;
const [lead,made]=['co-'+hex(rs),'ag-a0000000000000000000000000000002'];
for(const company of [rs,aleem]) engineRecord(company,{address:'http://127.0.0.1:9'});
const bothServing=async(/** @type {any} */ options)=>{ const fake=await engineServing(rs,options); engineRecord(aleem,fake); return fake; };
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const skillOf=(fake,company,name='company-knowledge')=>fake.settings.skills.get(space(company))?.get(name);
const requests=fake=>fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`);

test('the space is the database\'s name for it', () => {
 assert.equal(sharedSpace(rs),space(rs));
 assert.equal(sharedSpace(rs.toUpperCase()),space(rs));
});

test('a Company\'s shared space is made once with its Company knowledge empty and locked, also by two calls at once, and no Run can start on it', async () => {
 const fake=await bothServing();
 try {
  const engine=await companyEngine(rs);
  const both=await Promise.all([provideCompanySharedSpace(engine,rs),provideCompanySharedSpace(engine,rs)]);
  assert.deepEqual(both,[{state:'provided',folder:folder(rs)},{state:'provided',folder:folder(rs)}]);
  assert.deepEqual([...fake.settings.profiles.keys()].filter(name=>name.startsWith('cs-')),[space(rs)],'one space');
  const asked=fake.settings.managementRequests.filter(request=>request.method==='POST'&&request.path==='/api/profiles');
  assert.deepEqual(asked.map(request=>request.body),[{name:space(rs),no_skills:true},{name:space(rs),no_skills:true}],'made with no bundled Skills, never cloned');
  assert.deepEqual(requests(fake).filter(request=>request.startsWith('PUT /api/env')),[],'the space is given no Run API key');
  for(const path of ['/v1/capabilities','/v1/runs']) {
   const run=await fetch(`${fake.address}/p/${space(rs)}${path}`,{method:path==='/v1/runs'?'POST':'GET',headers:{Authorization:'Bearer test-only-key','Content-Type':'application/json'},body:path==='/v1/runs'?'{"input":"hello"}':undefined});
   assert.equal(run.status,401,path);
  }
  assert.equal(skillOf(fake,rs),knowledgeSkill({}));
  assert.equal(skillOf(fake,rs,'team-lessons'),undefined,'no lessons Skill is made');
  assert.ok(fake.settings.skillLocks.has(`${space(rs)}:company-knowledge`),'the space holds its Skill locked (#1027)');
  assert.equal(skillOf(fake,aleem),undefined,'another Company is given nothing');
 } finally { await fake.close(); }
});

test('a profile made reading the shared folder lists the Company knowledge as shared, holds it locked, and nothing writes it again', async () => {
 const fake=await bothServing();
 try {
  const space1=await provideCompanySpace(install(fake),{name:space(rs),skill:'company-knowledge',content:knowledgeSkill({})});
  assert.equal(space1.state,'provided');
  const asked=fake.settings.managementRequests.length;
  for(const name of [lead,made]) assert.equal((await provideProfile(install(fake),{name,soul:'',config:profileConfig(name),shared:{folder:space1.folder,skill:'company-knowledge'}})).state,'configured');
  const makes=fake.settings.managementRequests.slice(asked);
  for(const name of [lead,made]) {
   assert.deepEqual(fake.settings.profiles.get(name).config,{...profileConfig(name),skills:{external_dirs:[folder(rs)]}},name);
   assert.ok(fake.settings.skillLocks.has(`${name}:company-knowledge`),`${name} holds the Company knowledge locked`);
   const listed=await (await fetch(`${fake.managementAddress}/api/skills?profile=${name}`,{headers:{Authorization:'Bearer test-only-key'}})).json();
   assert.deepEqual(listed.filter(skill=>skill.name==='company-knowledge').map(skill=>[skill.provenance,skill.locked]),[['external',true]],name);
  }
  // Made once: the key, the settings and the lock are written, and nothing is read back.
  const written=makes.filter(request=>request.path.endsWith(`?profile=${made}`)).map(request=>`${request.method} ${request.path.split('?')[0]}`);
  assert.deepEqual(written,['PUT /api/env','PUT /api/config','PUT /api/skills/lock']);
 } finally { await fake.close(); }
});

test('a profile is not made reading a space whose Skill the Engine lost, so a later make can try again', async () => {
 const fake=await bothServing();
 try {
  const made1=await provideCompanySpace(install(fake),{name:space(rs),skill:'company-knowledge',content:knowledgeSkill({})});
  fake.settings.skills.get(space(rs)).delete('company-knowledge');
  assert.equal((await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:made1.folder,skill:'company-knowledge'}})).state,'failed');
  // The next make finds the space again, makes the Skill empty, and the profile is made.
  const again=await provideCompanySpace(install(fake),{name:space(rs),skill:'company-knowledge',content:knowledgeSkill({})});
  assert.equal(again.state,'provided');
  assert.equal((await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:again.folder,skill:'company-knowledge'}})).state,'configured');
  assert.ok(fake.settings.skillLocks.has(`${lead}:company-knowledge`));
 } finally { await fake.close(); }
});

test('a space whose lock the Engine refuses is not provided, so no profile is made reading it', async () => {
 const fake=await bothServing();
 try {
  fake.settings.skillLockFail=true;
  assert.equal((await provideCompanySpace(install(fake),{name:space(rs),skill:'company-knowledge',content:knowledgeSkill({})})).state,'failed');
  fake.settings.skillLockFail=false;
  assert.equal((await provideCompanySpace(install(fake),{name:space(rs),skill:'company-knowledge',content:knowledgeSkill({})})).state,'provided');
  assert.ok(fake.settings.skillLocks.has(`${space(rs)}:company-knowledge`));
 } finally { fake.settings.skillLockFail=false; await fake.close(); }
});

test('the Company knowledge people saved is kept when the space is made again', async () => {
 const fake=await bothServing();
 try {
  const engine=await companyEngine(rs);
  const first=await provideCompanySharedSpace(engine,rs);
  await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:first.folder,skill:'company-knowledge'}});
  const people={rpc:async(name,args)=>name==='check_company_knowledge'?{data:args.body,error:null}:name==='company_engine_target'?{data:[{profile:lead,profiles:[lead]}],error:null}:{data:null,error:null}};
  assert.equal(await saveKnowledge(people,{company:rs,part:'voice',body:'Like a colleague.'}),'companyKnowledgeSaved');
  assert.equal((await provideCompanySharedSpace(engine,rs)).state,'provided');
  assert.deepEqual((await readKnowledge(people,rs)).parts,{voice:'Like a colleague.'},'saved knowledge is kept');
 } finally { await fake.close(); }
});

test('the driver asks the Engine about reserved names only, and a refused key is refused', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.deepEqual(await provideSharedSpace(hermes,{name:'co-'+hex(rs)}),{state:'failed',folder:null});
  assert.deepEqual(await provideSharedSpace(hermes,{name:'default'}),{state:'failed',folder:null});
  assert.deepEqual(await provideCompanySpace(hermes,{name:'default',skill:'company-knowledge',content:'x'}),{state:'failed',folder:null});
  assert.deepEqual(await writeSharedSkill(hermes,{space:lead,name:'company-knowledge',content:'x'}),{state:'failed'});
  for(const profile of [space(rs),'default','writer']) assert.deepEqual(await releaseSharedSkill(hermes,{profile,skill:'team-lessons'}),{state:'failed'},profile);
  assert.deepEqual((await provideProfile(hermes,{name:lead,soul:'',config:profileConfig(lead),shared:{folder:'relative/skills',skill:'company-knowledge'}})).state,'failed');
  assert.deepEqual(fake.settings.managementRequests,[]);
  const refused={...hermes,key:'wrong-key'};
  assert.deepEqual(await provideSharedSpace(refused,{name:space(rs)}),{state:'refused',folder:null});
  assert.deepEqual(await provideCompanySpace(refused,{name:space(rs),skill:'company-knowledge',content:'x'}),{state:'refused',folder:null});
  assert.deepEqual(await writeSharedSkill(refused,{space:space(rs),name:'company-knowledge',content:'x'}),{state:'refused'});
  assert.deepEqual(await releaseSharedSkill(refused,{profile:lead,skill:'team-lessons'}),{state:'refused'});
  assert.deepEqual(await provideSharedSpace({...hermes,address:'http://8.8.8.8:8642',managementAddress:undefined},{name:space(rs)}),{state:'unreachable',folder:null});
 } finally { await fake.close(); }
});
