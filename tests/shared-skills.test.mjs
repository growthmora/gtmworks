import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { makeSharedSpace as provideCompanySharedSpace, completeSharedSpace, sharedSpace, lockedSkills, sharedSkillNames, noBusinessLines } from '../lib/shared-skills.mjs';
import { isTaskDraftsSkill, taskDraftsSkill, taskDraftsSkillUpdated } from '../lib/task-drafts-skill.mjs';
import { businessLinesSkill, indexLimit } from '../lib/business-lines-skill.mjs';
import { knowledgeSkill, knowledgeSkillUpdated, readKnowledge, saveKnowledge } from '../lib/company-knowledge-skill.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { provideSharedSpace, provideCompanySpace, writeSharedSkill, releaseSharedSkill, holdSharedSkill, readSkillLocks, finishSpaceLock } from '../lib/engine/skills.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { profileConfig } from '../lib/agent-toolsets.mjs';

// One shared Skills folder per Company (#122, ADR 0016): its shared space is made once, with the Company knowledge
// "company-knowledge" (#344) empty and locked there, and every profile of the Company reads it through what is written
// into the profile once as it is made (#1057, spec #1054): the one line that reads the folder and the profile's own lock
// on the Skill. No worker pass writes or checks any of it later.
const [pq,alder]=['10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003'];
const hex=id=>id.replaceAll('-','');
const space=company=>`cs-${hex(company)}`;
const folder=company=>`/opt/data/profiles/${space(company)}/skills`;
const [lead,made]=['co-'+hex(pq),'ag-a0000000000000000000000000000002'];
const made1=company=>`ag-b${hex(company).slice(1)}`;
for(const company of [pq,alder]) engineRecord(company,{address:'http://127.0.0.1:9'});
const bothServing=async(/** @type {any} */ options)=>{ const fake=await engineServing(pq,options); engineRecord(alder,fake); return fake; };
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const skillOf=(fake,company,name='company-knowledge')=>fake.settings.skills.get(space(company))?.get(name);
const requests=fake=>fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`);

test('the space is the database\'s name for it', () => {
 assert.equal(sharedSpace(pq),space(pq));
 assert.equal(sharedSpace(pq.toUpperCase()),space(pq));
});

test('a Company\'s shared space is made once with its Company knowledge empty and locked, also by two calls at once, and no Run can start on it', async () => {
 const fake=await bothServing();
 try {
  const engine=await companyEngine(pq);
  const both=await Promise.all([provideCompanySharedSpace(engine,pq),provideCompanySharedSpace(engine,pq)]);
  assert.deepEqual(both,[{state:'provided',folder:folder(pq)},{state:'provided',folder:folder(pq)}]);
  assert.deepEqual([...fake.settings.profiles.keys()].filter(name=>name.startsWith('cs-')),[space(pq)],'one space');
  const asked=fake.settings.managementRequests.filter(request=>request.method==='POST'&&request.path==='/api/profiles');
  assert.deepEqual(asked.map(request=>request.body),[{name:space(pq),no_skills:true},{name:space(pq),no_skills:true}],'made with no bundled Skills, never cloned');
  assert.deepEqual(requests(fake).filter(request=>request.startsWith('PUT /api/env')),[],'the space is given no Run API key');
  for(const path of ['/v1/capabilities','/v1/runs']) {
   const run=await fetch(`${fake.address}/p/${space(pq)}${path}`,{method:path==='/v1/runs'?'POST':'GET',headers:{Authorization:'Bearer test-only-key','Content-Type':'application/json'},body:path==='/v1/runs'?'{"input":"hello"}':undefined});
   assert.equal(run.status,401,path);
  }
  assert.equal(skillOf(fake,pq),knowledgeSkill({}));
  assert.equal(skillOf(fake,pq,'team-lessons'),undefined,'no lessons Skill is made');
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:company-knowledge`),'the space holds its Skill locked (#1027)');
  assert.equal(skillOf(fake,alder),undefined,'another Company is given nothing');
 } finally { await fake.close(); }
});

test('a profile made reading the shared folder lists each locked shared Skill as shared, holds each locked, and nothing writes them again', async () => {
 const fake=await bothServing();
 try {
  const space1=await provideCompanySpace(install(fake),{name:space(pq),skills:lockedSkills});
  assert.equal(space1.state,'provided');
  const asked=fake.settings.managementRequests.length;
  for(const name of [lead,made]) assert.equal((await provideProfile(install(fake),{name,soul:'',config:profileConfig(name),shared:{folder:space1.folder,skills:sharedSkillNames}})).state,'configured');
  const makes=fake.settings.managementRequests.slice(asked);
  for(const name of [lead,made]) {
   assert.deepEqual(fake.settings.profiles.get(name).config,{...profileConfig(name),tts:{edge:{voice:'en-US-AvaMultilingualNeural'}},skills:{external_dirs:[folder(pq)]}},name);
   const listed=await (await fetch(`${fake.managementAddress}/api/skills?profile=${name}`,{headers:{Authorization:'Bearer test-only-key'}})).json();
   for(const skill of sharedSkillNames) {
    assert.ok(fake.settings.skillLocks.has(`${name}:${skill}`),`${name} holds ${skill} locked`);
    assert.deepEqual(listed.filter(row=>row.name===skill).map(row=>[row.provenance,row.locked]),[['external',true]],`${name} ${skill}`);
   }
  }
  // Made once: its built-in Skills are looked for (#5072), then the key, the settings and the lock are written, and nothing is read back.
  const written=makes.filter(request=>request.path.endsWith(`?profile=${made}`)).map(request=>`${request.method} ${request.path.split('?')[0]}`);
  assert.deepEqual(written,['GET /api/skills','PUT /api/env','PUT /api/config',...sharedSkillNames.map(()=>'PUT /api/skills/lock')]);
 } finally { await fake.close(); }
});

test('the shared space is made with every locked Skill, each empty and locked there, and a space with more is made the same way', async () => {
 // #1155: the space holds any number of locked Skills, not only the Company knowledge.
 const fake=await bothServing();
 try {
  assert.deepEqual(sharedSkillNames,['company-knowledge','business-lines','task-drafts']);
  assert.equal((await provideCompanySharedSpace(await companyEngine(pq),pq)).state,'provided');
  assert.equal(skillOf(fake,pq,'business-lines'),noBusinessLines,'the Business lines start with none');
  for(const skill of sharedSkillNames) assert.ok(fake.settings.skillLocks.has(`${space(pq)}:${skill}`),`${skill} locked on the space`);
  const three=[...lockedSkills,{name:'house-rules',content:'---\nname: house-rules\ndescription: Rules\n---\nNone.\n'}];
  const made=await provideCompanySpace(install(fake),{name:space(alder),skills:three});
  assert.equal(made.state,'provided');
  for(const {name,content} of three) {
   assert.equal(skillOf(fake,alder,name),content,name);
   assert.ok(fake.settings.skillLocks.has(`${space(alder)}:${name}`),`${name} locked on the space`);
  }
  assert.equal((await provideProfile(install(fake),{name:made1(alder),soul:'',config:profileConfig(made1(alder)),shared:{folder:made.folder,skills:three.map(skill=>skill.name)}})).state,'configured');
  for(const {name} of three) assert.ok(fake.settings.skillLocks.has(`${made1(alder)}:${name}`),`the profile holds ${name} locked`);
  assert.deepEqual((await provideCompanySpace(install(fake),{name:space(alder),skills:[]})).state,'failed','a space needs a Skill');
  assert.deepEqual((await provideProfile(install(fake),{name:made1(alder),soul:'',config:profileConfig(made1(alder)),shared:{folder:made.folder,skills:[]}})).state,'failed');
 } finally { await fake.close(); }
});

// #2959: one draft in three places (the Agent's question, the Task's description, a file in its work folder) stopped
// agreeing once a person edited the description. Every Agent loads the rule that the description is the one copy.
test('the drafts rule says the draft is its Task\'s description, read again before more work, kept in no file, and linked in a conversation', () => {
 const [front,body]=taskDraftsSkill.split(/\n---\n/);
 assert.match(front,/^---\nname: task-drafts\ndescription: (.+)$/m);
 assert.ok([.../^description: (.+)$/m.exec(front)[1]].length<=indexLimit,'the description fits the Engine\'s Skills index');
 assert.match(body,/A draft for a Task on the board .* has one copy: the description of its Task, where people edit it/);
 // The plugin's rule keeps work in the conversation unless a Card is asked for: the drafts rule never makes one.
 assert.match(body,/A draft a person asks for in a conversation, with no Task, stays in the conversation: make no Task for it unless they ask for one\./);
 assert.match(body,/Write the draft in its Task's description: give it as the body when you make the Task with kanban_create\./);
 assert.match(body,/Before you work on a draft again, read its Task again with kanban_show and start from the description as it is now: a person may have changed it/);
 assert.match(body,/Keep no second copy of the draft: no file in your work folder holds the same text\. When the Task's delivery is a file, make that file from the description once the work is done/);
 assert.match(body,/In a conversation, name the Task, by its title and id, instead of pasting the draft a second time/);
 // Hermes's own Kanban protocol says where a worker's files go and how a deliverable is handed in; the rule points to it.
 assert.match(body,/when you complete the Kanban task, hand it in as its protocol says for deliverables/);
 assert.doesNotMatch(body,/HERMES_KANBAN_WORKSPACE|hermes kanban/,'nothing of the protocol is restated or contradicted');
 assert.deepEqual(lockedSkills.find(skill=>skill.name==='task-drafts'),{name:'task-drafts',content:taskDraftsSkill,update:taskDraftsSkillUpdated,owns:isTaskDraftsSkill});
 assert.ok(isTaskDraftsSkill(taskDraftsSkill));
 assert.equal(isTaskDraftsSkill('---\nname: task-drafts\ndescription: A hub Skill\n---\nTheirs.\n'),false);
 const theirs='---\nname: task-drafts\ndescription: A hub Skill an Administrator installed\n---\nTheirs.\n';
 assert.equal(taskDraftsSkillUpdated(theirs),theirs,'a Skill of the name that gtmworks did not write keeps its text');
 assert.equal(taskDraftsSkillUpdated(taskDraftsSkill),taskDraftsSkill);
});

test('a space made before a Skill joined the list is given it once, and a profile made before it is locked on it once', async () => {
 // #1155: the first start after the update gives an older space the new Skill and every older profile its lock.
 const fake=await bothServing();
 try {
  const old=await provideCompanySpace(install(fake),{name:space(pq),skills:[lockedSkills[0]]});
  await provideProfile(install(fake),{name:made,soul:'',config:profileConfig(made),shared:{folder:old.folder,skills:['company-knowledge']}});
  assert.deepEqual(await holdSharedSkill(install(fake),{profile:made,skill:'business-lines'}),{state:'absent'},'not in the space yet');
  fake.settings.skills.get(space(pq)).set('company-knowledge','---\nname: company-knowledge\ndescription: x\n---\nKept.\n');
  assert.equal((await provideCompanySharedSpace(await companyEngine(pq),pq)).state,'provided');
  assert.match(skillOf(fake,pq),/Kept\./,'the Company knowledge keeps its text');
  assert.equal(skillOf(fake,pq,'business-lines'),noBusinessLines);
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:business-lines`));
  assert.equal(fake.settings.skillLocks.has(`${made}:business-lines`),false);
  assert.deepEqual(await holdSharedSkill(install(fake),{profile:made,skill:'business-lines'}),{state:'locked'});
  assert.ok(fake.settings.skillLocks.has(`${made}:business-lines`));
  const asked=fake.settings.managementRequests.length;
  assert.deepEqual(await holdSharedSkill(install(fake),{profile:made,skill:'business-lines'}),{state:'unchanged'},'a second start writes nothing');
  assert.deepEqual(fake.settings.managementRequests.slice(asked).map(request=>request.method),['GET']);
  // A profile that reads no shared folder, one holding its own Skill by that name, and one the Engine does not have.
  fake.settings.profiles.get(made).config.skills={};
  assert.deepEqual(await holdSharedSkill(install(fake),{profile:made,skill:'business-lines'}),{state:'absent'});
  fake.settings.skills.set(made,new Map([['business-lines','---\nname: business-lines\ndescription: mine\n---\nMine.\n']]));
  assert.deepEqual(await holdSharedSkill(install(fake),{profile:made,skill:'business-lines'}),{state:'absent'},'an own Skill of the name is not locked here');
  assert.deepEqual(await holdSharedSkill(install(fake),{profile:'ag-f0000000000000000000000000000009',skill:'business-lines'}),{state:'missing'});
  for(const profile of [space(pq),'default']) assert.deepEqual(await holdSharedSkill(install(fake),{profile,skill:'business-lines'}),{state:'failed'},profile);
 } finally { await fake.close(); }
});

test('a profile is not made reading a space whose Skill the Engine lost, so a later make can try again', async () => {
 const fake=await bothServing();
 try {
  const made1=await provideCompanySpace(install(fake),{name:space(pq),skills:lockedSkills});
  fake.settings.skills.get(space(pq)).delete('company-knowledge');
  assert.equal((await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:made1.folder,skills:sharedSkillNames}})).state,'failed');
  // The next make finds the space again, makes the Skill empty, and the profile is made.
  const again=await provideCompanySpace(install(fake),{name:space(pq),skills:lockedSkills});
  assert.equal(again.state,'provided');
  assert.equal((await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:again.folder,skills:sharedSkillNames}})).state,'configured');
  assert.ok(fake.settings.skillLocks.has(`${lead}:company-knowledge`));
 } finally { await fake.close(); }
});

test('a space whose lock the Engine refuses is not provided, so no profile is made reading it', async () => {
 const fake=await bothServing();
 try {
  fake.settings.skillLockFail=true;
  assert.equal((await provideCompanySpace(install(fake),{name:space(pq),skills:lockedSkills})).state,'failed');
  fake.settings.skillLockFail=false;
  assert.equal((await provideCompanySpace(install(fake),{name:space(pq),skills:lockedSkills})).state,'provided');
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:company-knowledge`));
 } finally { fake.settings.skillLockFail=false; await fake.close(); }
});

test('the Company knowledge people saved is kept when the space is made again', async () => {
 const fake=await bothServing();
 try {
  const engine=await companyEngine(pq);
  const first=await provideCompanySharedSpace(engine,pq);
  await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:first.folder,skills:sharedSkillNames}});
  const people={rpc:async(name,args)=>name==='check_company_knowledge'?{data:args.body,error:null}:name==='company_engine_target'?{data:[{profile:lead,profiles:[lead]}],error:null}:{data:null,error:null}};
  assert.equal(await saveKnowledge(people,{company:pq,part:'voice',opened:'',body:'Like a colleague.'}),'companyKnowledgeSaved');
  assert.equal((await provideCompanySharedSpace(engine,pq)).state,'provided');
  assert.deepEqual((await readKnowledge(people,pq)).parts,{voice:'Like a colleague.'},'saved knowledge is kept');
 } finally { await fake.close(); }
});

// #1925: the Engine refuses a SKILL.md over its size with its own sentence (v0.23.0 tools/skill_manager_tool.py
// _validate_content_size, through hermes_cli/web_routers/skills.py update_skill_content). The shared write answers it as
// tooLong, its own state, so the screen can say why; any other 400 is failed as before, and the Skill keeps its text.
test('a shared Skill the Engine refuses for its size answers tooLong, and any other 400 stays failed', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  fake.settings.skills.set(space(pq),new Map([['company-knowledge','---\nname: company-knowledge\ndescription: x\n---\nKept.\n']]));
  fake.settings.skillTextRefusals.set('company-knowledge','SKILL.md content is 100001 characters (limit: 100,000). Consider splitting into a smaller SKILL.md with supporting files in references/ or templates.');
  assert.deepEqual(await writeSharedSkill(hermes,{space:space(pq),name:'company-knowledge',content:'x'.repeat(100001)}),{state:'tooLong'});
  assert.match(skillOf(fake,pq),/Kept\./,'the previous text stays');
  fake.settings.skillTextRefusals.set('company-knowledge','Description is 100 chars; a skill description must fit the 60-char skill index. Shorten it.');
  assert.deepEqual(await writeSharedSkill(hermes,{space:space(pq),name:'company-knowledge',content:'y'}),{state:'failed'},'any other 400 is failed as before');
  assert.match(skillOf(fake,pq),/Kept\./);
 } finally { await fake.close(); }
});

// #2060: the head an existing space gets is made from the text the Engine returns just before the write, not from a body
// the caller read earlier: a save that landed meanwhile keeps its part.
test('a head upgrade writes the text read at the write, never an older body', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  const oldHead='---\nname: company-knowledge\ndescription: What every agent of the company must know\n---\nThe company keeps the knowledge below for all of its agents. Follow it in all your work for this company. Its people keep it up to date, so do not save it to your memory.\n\n';
  fake.settings.skills.set(space(pq),new Map([['company-knowledge',`${oldHead}<!-- part: voice -->\n## Brand voice\nSaved meanwhile.\n`]]));
  const stale=knowledgeSkill({});
  assert.equal((await writeSharedSkill(hermes,{space:space(pq),name:'company-knowledge',content:stale,update:knowledgeSkillUpdated})).state,'written');
  assert.equal(skillOf(fake,pq),knowledgeSkill({voice:'Saved meanwhile.'}),'the part saved after the caller read is kept');
  assert.equal((await writeSharedSkill(hermes,{space:space(pq),name:'company-knowledge',content:stale,update:knowledgeSkillUpdated})).state,'unchanged','a second write changes nothing');
 } finally { await fake.close(); }
});

// #2060: a head the Engine refuses for one Skill leaves the Skills this pass gave in `given`, so the first start still
// locks every profile on them.
// #2959 (review of #2973): before task-drafts was reserved, an Administrator could install a hub Skill of that name for
// the Company. The first start after the update keeps its text and gives the space nothing in its place.
test('a task-drafts Skill the space held before the name was reserved is renamed at the first start, its text kept, and the space given the rule', async () => {
 // #2983 (vault decision 0192, option a): the hub Skill keeps its text under task-drafts-own, still shared, unlocked, no longer
 // the hub's; the space holds gtmworks's rule under the name, locked; a second start renames nothing.
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  const theirs='---\nname: task-drafts\ndescription: A hub Skill an Administrator installed\n---\nTheirs.\n';
  fake.settings.skills.set(space(pq),new Map([['company-knowledge',knowledgeSkill({})],['business-lines',noBusinessLines],['task-drafts',theirs]]));
  for(const skill of ['company-knowledge','business-lines']) fake.settings.skillLocks.add(`${space(pq)}:${skill}`);
  fake.settings.hubInstalled.set(space(pq),new Map([['task-drafts',{identifier:'skills-sh/acme/drafts/task-drafts',source:'skills-sh',trust_level:'community',version:1,edited:false}]]));
  // A text with another front matter is not gtmworks's; gtmworks's rule edited below its front matter still is.
  assert.equal(isTaskDraftsSkill(theirs),false);
  assert.equal(isTaskDraftsSkill(taskDraftsSkill.replace(/\n[^\n]*$/,'\nAnd one more line of ours.\n')),true);
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:['task-drafts'],held:sharedSkillNames,renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]});
  assert.equal(skillOf(fake,pq,'task-drafts-own'),theirs.replace('name: task-drafts','name: task-drafts-own'),'their text is kept under the new name');
  assert.equal(skillOf(fake,pq,'task-drafts'),taskDraftsSkill,'the space holds the rule');
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:task-drafts`),'locked there');
  assert.equal(fake.settings.skillLocks.has(`${space(pq)}:task-drafts-own`),false,'the renamed Skill is not locked');
  assert.equal(fake.settings.hubInstalled.get(space(pq)).has('task-drafts'),false,'no hub update brings the name back');
  // #3126: the rename is answered again until the Activity log has it, then no start names it.
  const again={state:'held',given:[],held:sharedSkillNames,renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]};
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),again,'a start before the line is logged answers the rename again');
  assert.deepEqual(await (await companyEngine(pq)).on('default').skills.loggedReserved({target:space(pq),renamed:again.renamed}),{state:'logged'});
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:[],held:sharedSkillNames,renamed:[],unfinished:[]},'a start after it is logged renames nothing');
  assert.equal(skillOf(fake,pq,'task-drafts-own'),theirs.replace('name: task-drafts','name: task-drafts-own'));
 } finally { await fake.close(); }
});

// #2983 review: an Administrator who unlocked gtmworks's rule in the space and edited it keeps the edit where it is: the rule
// is told apart by its front matter, so no start renames it or writes a second rule beside it.
test('gtmworks\'s rule edited in the space by an Administrator stays under its name, unrenamed and unlocked', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  const edited=taskDraftsSkill.replace(/\n[^\n]*$/,'\nKeep the draft in the Task, and say so in the chat.\n');
  fake.settings.skills.set(space(pq),new Map([['company-knowledge',knowledgeSkill({})],['business-lines',noBusinessLines],['task-drafts',edited]]));
  for(const skill of ['company-knowledge','business-lines']) fake.settings.skillLocks.add(`${space(pq)}:${skill}`);
  fake.settings.skillLockRecords.set(`${space(pq)}:task-drafts`,false);
  for(let start=0;start<2;start++) assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:[],held:sharedSkillNames,renamed:[],unfinished:[]});
  assert.equal(skillOf(fake,pq,'task-drafts'),edited,'the edit is kept');
  assert.equal(fake.settings.skills.get(space(pq)).has('task-drafts-own'),false,'no copy is made');
  assert.equal(fake.settings.skillLocks.has(`${space(pq)}:task-drafts`),false,'the Administrator\'s unlock is kept');
  assert.deepEqual(fake.settings.reservedRenameCalls,[],'the plugin is never asked to rename it');
 } finally { await fake.close(); }
});

// #2983 review: a hub Skill the plugin could not move off the name is left as it was: the name is unfinished, nothing is
// written over it, and the next start renames it.
test('a task-drafts Skill the plugin could not move leaves the name unfinished, its text in place, until a later start', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  const theirs='---\nname: task-drafts\ndescription: A hub Skill an Administrator installed\n---\nTheirs.\n';
  fake.settings.skills.set(space(pq),new Map([['company-knowledge',knowledgeSkill({})],['business-lines',noBusinessLines],['task-drafts',theirs]]));
  for(const skill of ['company-knowledge','business-lines']) fake.settings.skillLocks.add(`${space(pq)}:${skill}`);
  fake.settings.reservedRenameUnfinished.add('task-drafts');
  const error=console.error; console.error=()=>{};
  let first;
  try { first=await completeSharedSpace(await companyEngine(pq),pq); } finally { console.error=error; }
  assert.deepEqual(first,{state:'held',given:[],held:['company-knowledge','business-lines'],renamed:[],unfinished:['task-drafts']});
  assert.equal(skillOf(fake,pq,'task-drafts'),theirs,'their Skill is as it was');
  assert.equal(fake.settings.skillLocks.has(`${space(pq)}:task-drafts`),false,'and not locked');
  fake.settings.reservedRenameUnfinished.clear();
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:['task-drafts'],held:sharedSkillNames,renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]});
 } finally { fake.settings.reservedRenameUnfinished.clear(); await fake.close(); }
});

// #2983 review: an Administrator who took the lock off their own task-drafts in the space keeps it off once it is renamed:
// the space's record already names the reserved name unlocked, so gtmworks's rule written there is not locked over it.
test('a task-drafts Skill unlocked in the space is renamed and the rule written in its place stays unlocked', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  fake.settings.skills.set(space(pq),new Map([['company-knowledge',knowledgeSkill({})],['business-lines',noBusinessLines],['task-drafts','---\nname: task-drafts\ndescription: Theirs\n---\nTheirs.\n']]));
  for(const skill of ['company-knowledge','business-lines']) fake.settings.skillLocks.add(`${space(pq)}:${skill}`);
  fake.settings.skillLockRecords.set(`${space(pq)}:task-drafts`,false);
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:['task-drafts'],held:sharedSkillNames,renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]});
  assert.equal(skillOf(fake,pq,'task-drafts'),taskDraftsSkill,'the space holds the rule');
  assert.equal(fake.settings.skillLocks.has(`${space(pq)}:task-drafts`),false,'and the Administrator\'s unlock is kept');
 } finally { await fake.close(); }
});

test('a head that cannot be written does not drop the Skills the space was given in the same pass', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  const old='---\nname: business-lines\ndescription: The company\'s business lines and how to pick one\n---\nKept.\n';
  fake.settings.skills.set(space(pq),new Map([['business-lines',old]]));
  fake.settings.skillWriteFail.add('business-lines');
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:['company-knowledge','task-drafts'],held:['company-knowledge','business-lines','task-drafts'],renamed:[],unfinished:[]});
  assert.equal(skillOf(fake,pq),knowledgeSkill({}),'the Company knowledge is given');
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:company-knowledge`),'and locked on the space');
  assert.equal(skillOf(fake,pq,'business-lines'),old,'the Skill it could not write keeps its text');
  fake.settings.skillWriteFail.clear();
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:[],held:sharedSkillNames,renamed:[],unfinished:[]});
  assert.match(skillOf(fake,pq,'business-lines'),/Settings › Business lines/,'the next start writes the head');
 } finally { fake.settings.skillWriteFail.clear(); await fake.close(); }
});

// #5473: the first start after the update gives a space that holds the business lines the new rule on a line's own Skill,
// its lines as they were and the lock kept; the next start writes nothing.
test('a space\'s business lines take the new rule on a line\'s own Skill at one start, and the next writes nothing', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  const now=businessLinesSkill([{slug:'courses',name:'Courses',description:'Offline and live.'}]);
  const before=now.replace('Before any work for a line, in a chat, a Routine or a card, read','Before you work on a card of a line, read');
  assert.notEqual(before,now);
  fake.settings.skills.set(space(pq),new Map([['business-lines',before]]));
  fake.settings.skillLocks.add(`${space(pq)}:business-lines`);
  const writes=()=>requests(fake).filter(request=>request.startsWith('PUT /api/skills/content')).length;
  assert.equal((await completeSharedSpace(await companyEngine(pq),pq)).state,'held');
  assert.equal(skillOf(fake,pq,'business-lines'),now);
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:business-lines`),'still locked');
  const written=writes();
  assert.equal((await completeSharedSpace(await companyEngine(pq),pq)).state,'held');
  assert.equal(writes(),written,'a second start writes nothing');
 } finally { await fake.close(); }
});

test('the driver asks the Engine about reserved names only, and a refused key is refused', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.deepEqual(await provideSharedSpace(hermes,{name:'co-'+hex(pq)}),{state:'failed',folder:null});
  assert.deepEqual(await provideSharedSpace(hermes,{name:'default'}),{state:'failed',folder:null});
  assert.deepEqual(await provideCompanySpace(hermes,{name:'default',skills:[{name:'company-knowledge',content:'x'}]}),{state:'failed',folder:null});
  assert.deepEqual(await writeSharedSkill(hermes,{space:lead,name:'company-knowledge',content:'x'}),{state:'failed'});
  for(const profile of [space(pq),'default','writer']) assert.deepEqual(await releaseSharedSkill(hermes,{profile,skill:'team-lessons'}),{state:'failed'},profile);
  assert.deepEqual((await provideProfile(hermes,{name:lead,soul:'',config:profileConfig(lead),shared:{folder:'relative/skills',skills:sharedSkillNames}})).state,'failed');
  assert.deepEqual(fake.settings.managementRequests,[]);
  const refused={...hermes,key:'wrong-key'};
  assert.deepEqual(await provideSharedSpace(refused,{name:space(pq)}),{state:'refused',folder:null});
  assert.deepEqual(await provideCompanySpace(refused,{name:space(pq),skills:[{name:'company-knowledge',content:'x'}]}),{state:'refused',folder:null});
  assert.deepEqual(await writeSharedSkill(refused,{space:space(pq),name:'company-knowledge',content:'x'}),{state:'refused'});
  assert.deepEqual(await releaseSharedSkill(refused,{profile:lead,skill:'team-lessons'}),{state:'refused'});
  assert.deepEqual(await provideSharedSpace({...hermes,address:'http://8.8.8.8:8642',managementAddress:undefined},{name:space(pq)}),{state:'unreachable',folder:null});
 } finally { await fake.close(); }
});

// #2983: the Engine's own lock record, read through the plugin, tells a lock never placed from one a person took off.
test('a profile\'s or a space\'s lock record says which locks landed, and the driver locks only where none ever did', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  const made=await provideCompanySpace(hermes,{name:space(pq),skills:lockedSkills});
  await provideProfile(hermes,{name:lead,soul:'',config:profileConfig(lead),shared:{folder:made.folder,skills:sharedSkillNames}});
  assert.deepEqual(await readSkillLocks(hermes,{target:lead}),{state:'found',locks:Object.fromEntries(sharedSkillNames.map(skill=>[skill,true]))});
  await fetch(`${fake.managementAddress}/api/skills/lock?profile=${lead}`,{method:'PUT',headers:{Authorization:'Bearer test-only-key','Content-Type':'application/json'},body:JSON.stringify({name:'task-drafts',locked:false})});
  assert.equal((await readSkillLocks(hermes,{target:lead})).locks['task-drafts'],false,'an unlock is recorded as unlocked');
  assert.deepEqual(await holdSharedSkill(hermes,{profile:lead,skill:'task-drafts'}),{state:'kept'},'a person\'s unlock is kept');
  assert.equal(fake.settings.skillLocks.has(`${lead}:task-drafts`),false);
  // A lock that never landed: no record at all.
  fake.settings.skillLocks.delete(`${lead}:business-lines`);
  fake.settings.skillLockRecords.delete(`${lead}:business-lines`);
  assert.deepEqual(await holdSharedSkill(hermes,{profile:lead,skill:'business-lines'}),{state:'locked'});
  fake.settings.skillLocks.delete(`${space(pq)}:business-lines`);
  fake.settings.skillLockRecords.delete(`${space(pq)}:business-lines`);
  assert.deepEqual(await finishSpaceLock(hermes,{space:space(pq),skill:'business-lines'}),{state:'locked'});
  assert.deepEqual(await finishSpaceLock(hermes,{space:space(pq),skill:'business-lines'}),{state:'unchanged'});
  assert.deepEqual(await readSkillLocks(hermes,{target:space(alder)}),{state:'missing',locks:null},'a space the Engine does not have');
  for(const target of ['default','writer']) assert.deepEqual(await readSkillLocks(hermes,{target}),{state:'failed',locks:null},target);
  assert.deepEqual(await finishSpaceLock(hermes,{space:lead,skill:'business-lines'}),{state:'failed'},'only a space');
  assert.deepEqual(await readSkillLocks({...hermes,key:'wrong-key'},{target:lead}),{state:'refused',locks:null});
 } finally { await fake.close(); }
});

// #2983 (review): a lock record the Engine cannot read, or a Skill whose text was not read, leaves that one Skill unlocked
// for the next start; the Skills the same pass gave are still given and locked, so no Company is held up for good.
test('an unreadable lock record or an unread Skill leaves only that Skill for the next start', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.equal((await provideSharedSpace(hermes,{name:space(pq)})).state,'provided');
  fake.settings.skills.set(space(pq),new Map([['company-knowledge',knowledgeSkill({})]]));
  fake.settings.skillLockRecordFail=true;
  const logged=[]; const error=console.error; console.error=(...line)=>{ logged.push(line.join(' ')); };
  try { assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:['business-lines','task-drafts'],held:['business-lines','task-drafts'],renamed:[],unfinished:['company-knowledge']}); }
  finally { console.error=error; }
  assert.deepEqual(logged,[`Shared Skill lock not finished: ${space(pq)} company-knowledge failed`]);
  assert.equal(fake.settings.skillLocks.has(`${space(pq)}:company-knowledge`),false,'nothing locked over a record not read');
  for(const skill of ['business-lines','task-drafts']) assert.ok(fake.settings.skillLocks.has(`${space(pq)}:${skill}`),`${skill} given and locked`);
  fake.settings.skillLockRecordFail=false;
  assert.deepEqual(await completeSharedSpace(await companyEngine(pq),pq),{state:'held',given:[],held:sharedSkillNames,renamed:[],unfinished:[]},'the next start finishes it');
  assert.ok(fake.settings.skillLocks.has(`${space(pq)}:company-knowledge`));
 } finally { fake.settings.skillLockRecordFail=false; await fake.close(); }
});

// #2983 (review): a Skill the space holds whose text the Engine did not answer at the head's read may be one gtmworks did
// not write (a hub Skill on a reserved name): it is neither locked on the space nor handed to the profiles.
test('a held Skill whose text was not read is not locked', async () => {
 const asked=[];
 const skills={
  writeShared:async({name,onlyNew,update})=>onlyNew?{state:'unchanged'}:name==='task-drafts'?{state:'unreachable'}:(update(taskDraftsSkill.replace('task-drafts',name)),{state:'unchanged'}),
  finishSpaceLock:async({skill})=>{ asked.push(skill); return {state:'unchanged'}; },
  keptReserved:async()=>({state:'kept',renamed:[],unfinished:[]}),
  lockSpace:async()=>({state:'locked'})};
 const error=console.error; console.error=()=>{};
 try { assert.deepEqual(await completeSharedSpace({on:()=>({skills})},pq),{state:'held',given:[],held:['company-knowledge','business-lines'],renamed:[],unfinished:['task-drafts']}); }
 finally { console.error=error; }
 assert.deepEqual(asked,['company-knowledge','business-lines'],'no lock is asked for the Skill not read');
});

// #3126 (review): a rename an earlier start stopped part way in the shared space is finished at the next start, before
// a Skill is written on its name, and answered for the Activity log.
test('a rename stopped part way in the shared space is finished at the next start before any Skill is written', async () => {
 const asked=[];
 const skills={
  keptReserved:async({target})=>{ asked.push(['kept',target]); return {state:'kept',renamed:[],unfinished:['task-drafts']}; },
  freeReserved:async({target,names})=>{ asked.push(['free',target,names]); return {state:'freed',renamed:[{from:'task-drafts',to:'task-drafts-own'}],unfinished:[]}; },
  writeShared:async({name,onlyNew,update})=>{ asked.push(['write',name]); if(!onlyNew) update(name==='task-drafts'?taskDraftsSkill:knowledgeSkill({}).replace('company-knowledge',name)); return {state:'unchanged'}; },
  finishSpaceLock:async()=>({state:'unchanged'}),
  lockSpace:async()=>({state:'locked'})};
 const answer=await completeSharedSpace({on:()=>({skills})},pq);
 assert.deepEqual(asked.slice(0,3),[['kept',space(pq)],['free',space(pq),['task-drafts']],['write','company-knowledge']],'finished before the first write');
 assert.deepEqual(answer.renamed,[{from:'task-drafts',to:'task-drafts-own'}],'and handed to the Activity log once');
});

// #3126 (review): a rename whose finish fails at the next start leaves its name unwritten, so the Skill it moved is never
// taken for one made since; the other Skills are still given, and the space is left to a later start.
test('a rename in the shared space that still cannot be finished leaves its name unwritten, and the space unfinished', async () => {
 const written=[];
 const skills={
  keptReserved:async()=>({state:'kept',renamed:[],unfinished:['task-drafts']}),
  freeReserved:async()=>({state:'failed',renamed:null}),
  writeShared:async({name,onlyNew,update})=>{ written.push(name); if(!onlyNew) update(knowledgeSkill({}).replace('company-knowledge',name)); return {state:'unchanged'}; },
  finishSpaceLock:async()=>({state:'unchanged'}),
  lockSpace:async()=>({state:'locked'})};
 const error=console.error; console.error=()=>{};
 let answer;
 try { answer=await completeSharedSpace({on:()=>({skills})},pq); } finally { console.error=error; }
 assert.ok(!written.includes('task-drafts'),'nothing is written on the name its rename has not left');
 assert.deepEqual(answer,{state:'held',given:[],held:['company-knowledge','business-lines'],renamed:[],unfinished:['task-drafts']});
});

// #3126 (review): a space whose rename record the Engine does not answer now is not counted done: a rename it holds may be
// unlogged, so the worker tries the space again rather than stop.
test('a shared space whose rename record cannot be read now is left to a later start', async () => {
 const written=[];
 const skills={
  keptReserved:async()=>({state:'unreachable',renamed:null}),
  writeShared:async({name})=>{ written.push(name); return {state:'unchanged'}; },
  finishSpaceLock:async()=>({state:'unchanged'}),
  lockSpace:async()=>({state:'locked'})};
 assert.deepEqual(await completeSharedSpace({on:()=>({skills})},pq),{state:'unreachable'});
 assert.deepEqual(written,[],'no Skill is written before its record is read');
});

// #3126 (review): the Engine takes at most 64 renames a call, so a longer list is told in parts, and every rename in it
// is taken off the record.
test('more renames than the Engine takes in one call are all taken off its record', async () => {
 const fake=await bothServing();
 try {
  const renamed=Array.from({length:65},(_,at)=>({from:'task-drafts',to:`task-drafts-own-${at+2}`}));
  assert.equal((await provideSharedSpace(install(fake),{name:space(pq)})).state,'provided');
  fake.settings.reservedJournal.set(space(pq),renamed.map(row=>({...row})));
  fake.settings.reservedLoggedCalls=0;
  assert.deepEqual(await (await companyEngine(pq)).on('default').skills.loggedReserved({target:space(pq),renamed}),{state:'logged'});
  assert.deepEqual(fake.settings.reservedJournal.get(space(pq)),[]);
  assert.equal(fake.settings.reservedLoggedCalls,2);
 } finally { await fake.close(); }
});
