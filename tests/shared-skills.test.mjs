import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord } from './engine-records.mjs';
import { withNoEngine, engineServing } from './engine-records.mjs';
import { withDriver } from './engine-records.mjs';
import { keepSharedSkills, releaseTeamLessons } from '../lib/shared-skills.mjs';
import { knowledgeSkill, readKnowledge, saveKnowledge } from '../lib/company-knowledge-skill.mjs';
import { provideSharedSpace, writeSharedSkill, shareSkills, releaseSharedSkill } from '../lib/engine/skills.mjs';
import { hermesEngine as engineFor } from '../lib/engine/contract.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'provide':'skills.provideSpace','write':'skills.writeShared','share':'skills.share'};

// One shared Skills folder per Company (#122, ADR 0016): the worker makes each Company's shared space once, makes its
// Company knowledge there as "company-knowledge" (#344), and has every Agent profile of the Company read that folder
// alone, auto-load the Skill and hold it locked; until then no Run starts on the profile. The team's lessons Skill an
// install holds from before #929 keeps its last text, is never written again and is let go of its lock.
const [rs,aleem]=['10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000003'];
const hex=id=>id.replaceAll('-','');
const space=company=>`cs-${hex(company)}`;
const folder=company=>`/opt/data/profiles/${space(company)}/skills`;
const [lead,moved,made]=['co-'+hex(rs),'ag-a0000000000000000000000000000001','ag-a0000000000000000000000000000002'];
const aleemLead='co-'+hex(aleem);
// Both Companies' Engine records; a test with a fake Engine points them at it.
for(const company of [rs,aleem]) engineRecord(company,{address:'http://127.0.0.1:9'});
// One fake Engine serving both Companies, as each one's record names it.
const bothServing=async(/** @type {any} */ options)=>{ const fake=await engineServing(rs,options); engineRecord(aleem,fake); return fake; };
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const skillOf=(fake,company,name='company-knowledge')=>fake.settings.skills.get(space(company))?.get(name);
const requests=fake=>fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`);

// The worker's database, as shared_skills_work and the record functions answer (supabase/tests/shared_skills.sql proves
// them): each Company's profiles not yet confirmed and its space's folder once recorded. The lessons it still lists
// (`rules`, approved and not removed) are read by no one (#929).
function sharedDatabase(companies) {
 const spaces=new Map(); const shared=new Set(); const calls=[];
 const rpc=async(name,args)=>{
  calls.push(`${name}${args?.engine_profile?` ${args.engine_profile}`:args?.c?` ${args.c}`:''}`);
  if(name==='shared_skills_work') return {data:Object.entries(companies).map(([company,{profiles,rules}])=>({company_id:company,profile:space(company),folder:spaces.get(company)??null,
   lessons:rules.filter(rule=>rule.suggestion==='approved'&&!rule.removed).map(rule=>rule.body),profiles:profiles.filter(profile=>!shared.has(profile)).map(profile=>({profile}))})),error:null};
  if(name==='record_shared_space') { if(!spaces.has(args.c)) spaces.set(args.c,args.folder); return {data:spaces.get(args.c),error:null}; }
  if(name==='record_shared_skills') { const own=spaces.has(args.c)&&companies[args.c].profiles.includes(args.engine_profile); if(own) shared.add(args.engine_profile); return {data:own,error:null}; }
  if(name==='forget_shared_space') { spaces.delete(args.c); for(const profile of companies[args.c].profiles) shared.delete(profile); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 };
 return {rpc,calls,spaces,shared};
}
// Profiles the Engine already has, each with its Run API key, as the profile loops leave them.
const profilesOn=(fake,names)=>{ for(const name of names) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{}}); };

test('a Company\'s shared space is made once, also by two workers at once, and no Run can start on it', async () => {
 const fake=await bothServing();
 try {
  profilesOn(fake,[lead]);
  const db=sharedDatabase({[rs]:{profiles:[lead],rules:[]}});
  await Promise.all([keepSharedSkills(db,{}),keepSharedSkills(db,{})]);
  assert.deepEqual([...fake.settings.profiles.keys()].filter(name=>name.startsWith('cs-')),[space(rs)],'one space');
  assert.deepEqual(db.spaces,new Map([[rs,folder(rs)]]));
  const made=fake.settings.managementRequests.filter(request=>request.method==='POST'&&request.path==='/api/profiles');
  assert.deepEqual(made.map(request=>request.body),[{name:space(rs),no_skills:true},{name:space(rs),no_skills:true}],'made with no bundled Skills, never cloned');
  assert.deepEqual(requests(fake).filter(request=>request.startsWith('PUT /api/env')),[],'the space is given no Run API key');
  for(const path of ['/v1/capabilities','/v1/runs']) {
   const run=await fetch(`${fake.address}/p/${space(rs)}${path}`,{method:path==='/v1/runs'?'POST':'GET',headers:{Authorization:'Bearer test-only-key','Content-Type':'application/json'},body:path==='/v1/runs'?'{"input":"hello"}':undefined});
   assert.equal(run.status,401,path);
  }
  assert.equal(fake.settings.runs.length,0);
  assert.equal(skillOf(fake,rs),knowledgeSkill({}));
  assert.equal(skillOf(fake,rs,'team-lessons'),undefined,'no lessons Skill is made');
  const before=requests(fake).length;
  await keepSharedSkills(db,{});
  assert.deepEqual(requests(fake).slice(before),[`GET /api/skills/content?profile=${space(rs)}&name=company-knowledge`,`GET /api/skills?profile=${space(rs)}`],'a made space is never made again, and its Skill\'s lock is read back');
 } finally { await fake.close(); }
});

test('the shared space\'s lock is read back, so one the Engine refused is placed on the next pass (#1027)', async () => {
 const fake=await bothServing();
 try {
  profilesOn(fake,[lead]);
  const db=sharedDatabase({[rs]:{profiles:[lead],rules:[]}});
  await keepSharedSkills(db,{});
  const key=`${space(rs)}:company-knowledge`;
  assert.ok(fake.settings.skillLocks.has(key),'the space holds its Skill locked');
  // A lock taken off the space, and a pass whose write the Engine refuses: the pass is not recorded as done.
  fake.settings.skillLocks.delete(key);
  fake.settings.skillLockFail=true;
  await keepSharedSkills(db,{memory:{marks:new Map(),drift:0}});
  assert.ok(!fake.settings.skillLocks.has(key),'the refused lock is still not held');
  fake.settings.skillLockFail=false;
  await keepSharedSkills(db,{memory:{marks:new Map(),drift:0}});
  assert.ok(fake.settings.skillLocks.has(key),'the next pass reads the lock and places it');
 } finally { fake.settings.skillLockFail=false; await fake.close(); }
});

test('the main Agent\'s, a new Agent\'s and a moved Agent\'s profiles read their Company\'s folder alone and lock the Company knowledge', async () => {

 const fake=await bothServing();
 try {
  fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  fake.settings.defaultCredentials['openai-codex']='root-codex-token';
  profilesOn(fake,[lead,aleemLead]);
  // The new Agent's profile as Lead's call makes it, and the moved Agent's as its move makes it.
  const engine=engineFor(install(fake));
  for(const name of [made,moved]) assert.equal((await engine.provideAgent({name,instructions:'You write.',level:1})).state,'provided');
  const db=sharedDatabase({[rs]:{profiles:[made,moved,lead],rules:[]},[aleem]:{profiles:[aleemLead],rules:[]}});
  const pass=fake.settings.managementRequests.length;
  assert.deepEqual(await keepSharedSkills(db,{}),{made:2,written:2,shared:4});
  const passed=fake.settings.managementRequests.slice(pass);
  for(const [company,profiles] of [[rs,[made,moved,lead]],[aleem,[aleemLead]]]) for(const profile of profiles) {
   const asked=passed.filter(request=>request.method==='PUT'&&request.path.endsWith(`?profile=${profile}`));
   assert.deepEqual(asked.map(request=>[request.path.split('?')[0],request.body]),[
    ['/api/config',{config:{skills:{external_dirs:[folder(company)]}}}],
    ['/api/skills/lock',{name:'company-knowledge',locked:true}]],profile);
   assert.deepEqual(fake.settings.profiles.get(profile).config.skills,{external_dirs:[folder(company)]},profile,'the folder is a profile\'s own; the Skill loads everywhere from the managed configuration');
   assert.ok(fake.settings.skillLocks.has(`${profile}:company-knowledge`),profile);
   assert.ok(!fake.settings.skillLocks.has(`${profile}:team-lessons`),profile);
  }
  for(const request of passed) {
   const named=[rs,aleem].filter(company=>request.path.includes(hex(company))||JSON.stringify(request.body??'').includes(hex(company)));
   assert.ok(named.length<=1,`${request.method} ${request.path} names one Company only`);
  }
  assert.deepEqual([...db.shared].sort(),[made,moved,lead,aleemLead].sort());
  const before=requests(fake).length;
  assert.deepEqual(await keepSharedSkills(db,{}),{made:0,written:0,shared:0});
  assert.deepEqual(requests(fake).slice(before).filter(request=>!request.startsWith('GET')),[],'a confirmed profile and an unchanged Skill are written nothing');
 } finally { await fake.close(); }
});

// #929, on an install whose team approved lessons: the update leaves the team's lessons Skill in the Company's folder
// with its last text, and no pass writes it again, however the database's old lessons read. Every profile that held it
// locked is let go of the lock once, and keeps loading it; an edit an Administrator then makes in the Engine is kept,
// and no later pass puts the old text back or locks it again.
test('the team\'s lessons Skill keeps its last text after an upkeep pass, its lock is let go, and it can then be edited', async () => {
 const fake=await bothServing();
 try {
  profilesOn(fake,[lead,made,aleemLead]);
  const last='---\nname: team-lessons\ndescription: Lessons the team approved for every agent\n---\nLessons the team approved. Follow each one.\n\n- No emojis\n';
  // As the release before #929 left the install: the Skill written, every profile of the first Company loading it locked.
  const spaces=new Map([[rs,folder(rs)]]);
  fake.settings.profiles.set(space(rs),{soul:'',provider:'auto',model:'',key:'',config:{},credentials:{}});
  fake.settings.skills.set(space(rs),new Map([['team-lessons',last],['company-knowledge',knowledgeSkill({})]]));
  for(const profile of [lead,made]) {
   fake.settings.profiles.get(profile).config.skills={external_dirs:[folder(rs)],auto_load:['team-lessons','company-knowledge']};
   for(const name of ['team-lessons','company-knowledge']) fake.settings.skillLocks.add(`${profile}:${name}`);
  }
  const db=sharedDatabase({[rs]:{profiles:[lead,made],rules:[{body:'No emojis',suggestion:'approved'},{body:'Sign every post',suggestion:'approved'}]},[aleem]:{profiles:[aleemLead],rules:[]}});
  for(const [company,at] of spaces) db.spaces.set(company,at);
  const listing={from:(/** @type {string} */ table)=>({select:async()=>table==='hermes_agents'?{data:[{company_id:rs,profile:lead},{company_id:rs,profile:made},{company_id:aleem,profile:aleemLead}],error:null}:{data:[{company_id:rs,profile:lead}],error:null}})};
  const released=new Set();
  for(let pass=0;pass<2;pass++) { await keepSharedSkills(db,{memory:{marks:new Map(),drift:0}}); await releaseTeamLessons(listing,{released}); }
  assert.equal(skillOf(fake,rs,'team-lessons'),last,'its last text is kept, word for word');
  assert.equal(skillOf(fake,aleem,'team-lessons'),undefined,'a Company that had none is given none');
  for(const profile of [lead,made]) {
   assert.ok(!fake.settings.skillLocks.has(`${profile}:team-lessons`),`${profile} holds it unlocked`);
   assert.ok(fake.settings.skillLocks.has(`${profile}:company-knowledge`),`${profile} still holds the Company knowledge locked`);
   assert.deepEqual(fake.settings.profiles.get(profile).config.skills.auto_load,['team-lessons','company-knowledge'],`${profile} still loads it`);
  }
  assert.equal(fake.settings.managementRequests.filter(request=>request.method==='PUT'&&request.path.startsWith('/api/skills/lock')&&request.body?.name==='team-lessons').length,2,'each lock is let go once');
  // An Administrator edits it in the Engine like any shared Skill, and the next passes keep the edit.
  const edited='---\nname: team-lessons\ndescription: Edited by the team\n---\nWrite in a warm voice.\n';
  const changed=await fetch(`${fake.managementAddress??fake.address}/api/skills/content?profile=${space(rs)}`,{method:'PUT',headers:{Authorization:'Bearer test-only-key','Content-Type':'application/json'},body:JSON.stringify({name:'team-lessons',content:edited})});
  assert.ok(changed.ok,`the Skill is written (HTTP ${changed.status})`);
  for(let pass=0;pass<2;pass++) { await keepSharedSkills(db,{memory:{marks:new Map(),drift:0}}); await releaseTeamLessons(listing,{released:new Set()}); }
  assert.equal(skillOf(fake,rs,'team-lessons'),edited,'no pass puts the old text back');
  assert.ok(!fake.settings.skillLocks.has(`${lead}:team-lessons`),'nor locks it again');
 } finally { await fake.close(); }
});

test('a space the Engine lost is forgotten, and made again with its Skill and its profiles on the next pass', async () => {
 const fake=await bothServing();
 try {
  profilesOn(fake,[lead]);
  const db=sharedDatabase({[rs]:{profiles:[lead],rules:[]}});
  // #772: a Company whose row did not change is checked again by the slow pass for drift, five minutes on.
  let clock=1e6; const options={hermes:install(fake),memory:{marks:new Map(),drift:0},now:()=>clock};
  await keepSharedSkills(db,options);
  // The space's folder is recorded by the first pass, so the second reads the row it then keeps.
  clock+=1000; await keepSharedSkills(db,options);
  fake.settings.profiles.delete(space(rs)); fake.settings.skills.delete(space(rs));
  clock+=1000; await keepSharedSkills(db,options);
  assert.deepEqual([db.spaces.size,db.shared.size],[1,1],'nothing is asked of the Engine while the row is unchanged');
  clock+=300000; await keepSharedSkills(db,options);
  assert.deepEqual([db.spaces.size,db.shared.size],[0,0],'the drift pass finds the space lost: it is forgotten and its Company\'s profiles wait');
  clock+=1000; assert.deepEqual(await keepSharedSkills(db,options),{made:1,written:1,shared:1});
  assert.equal(skillOf(fake,rs),knowledgeSkill({}));
 } finally { await fake.close(); }
});

test('a profile with its own company-knowledge keeps it and stays unconfirmed, and the space and the other profiles are kept', async () => {
 const fake=await bothServing();
 try {
  profilesOn(fake,[lead,made]);
  const own='---\nname: company-knowledge\ndescription: The Agent\'s own\n---\nMine.\n';
  fake.settings.skills.set(made,new Map([['company-knowledge',own]]));
  const db=sharedDatabase({[rs]:{profiles:[lead,made],rules:[]}});
  for(let pass=0;pass<2;pass++) await keepSharedSkills(db,{});
  assert.deepEqual(db.calls.filter(call=>call.startsWith('forget_shared_space')),[],'the space is never forgotten');
  assert.deepEqual([...db.shared],[lead],'only the profile that reads the shared Skill is confirmed');
  assert.equal(fake.settings.skills.get(made).get('company-knowledge'),own,'the profile\'s own Skill is kept');
 } finally { await fake.close(); }
});

test('every profile reads the Company\'s shared folder and holds the Company knowledge locked; the worker makes it empty once and never rewrites what people saved', async () => {
 const fake=await bothServing();
 try {
  profilesOn(fake,[lead]);
  const db=sharedDatabase({[rs]:{profiles:[lead],rules:[]}});
  await keepSharedSkills(db,{});
  assert.equal(fake.settings.skills.get(space(rs)).get('company-knowledge'),knowledgeSkill({}));
  assert.deepEqual(fake.settings.profiles.get(lead).config.skills,{external_dirs:[folder(rs)]},'the folder is written once; skills.auto_load is the managed configuration\'s');
  assert.ok(fake.settings.skillLocks.has(`${lead}:company-knowledge`));
  assert.deepEqual([...db.shared],[lead]);
  const people={rpc:async(name,args)=>name==='check_company_knowledge'?{data:args.body,error:null}:name==='company_engine_target'?{data:[{profile:lead,profiles:[lead]}],error:null}:{data:null,error:null}};
  assert.equal(await saveKnowledge(people,{company:rs,part:'voice',body:'Like a colleague.'}),'companyKnowledgeSaved');
  db.shared.clear();
  await keepSharedSkills(db,{});
  assert.deepEqual((await readKnowledge(people,rs)).parts,{voice:'Like a colleague.'},'saved knowledge is kept');
 } finally { await fake.close(); }
});

// The worker with a fake driver: every call, in order, in one log the database shares.
function drivenDatabase(work,{fail}={}) {
 const log=[];
 return {log,rpc:async(name,args)=>{
  log.push(`${name}${args?.engine_profile?` ${args.engine_profile}`:args?.c?` ${args.c}`:''}`);
  if(fail===`${name} ${args?.c}`) return {data:null,error:{message:`${name} refused`}};
  if(name==='shared_skills_work') return {data:work,error:null};
  if(name==='record_shared_space') return {data:args.folder,error:null};
  if(name==='record_shared_skills') return {data:true,error:null};
  if(name==='forget_shared_space') return {data:null,error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
}
const answering=(log,states={})=>({
 provide:async(_,{name})=>{ log.push(`provide ${name}`); return states.provide?.(name)??{state:'provided',folder:`/opt/data/profiles/${name}/skills`}; },
 write:async(_,{space:name,name:skill})=>{ log.push(`write ${name} ${skill}`); return {state:states.write?.(name)??'written'}; },
 share:async(_,{profile,folder:read,skill})=>{ log.push(`share ${profile} ${read} ${skill}`); return {state:states.share?.(profile)??'shared'}; }});
// The database still lists a Company's old lessons (shared_skills_work), which the worker never writes (#929).
const row=(company,extra={})=>({company_id:company,profile:space(company),folder:null,lessons:['No emojis'],profiles:[{profile:'co-'+hex(company)}],...extra});

test('the worker makes the space, records it, makes the Company knowledge, then shares each profile and records it; one Company never holds back another', async () => {
 const db=drivenDatabase([row(rs,{profiles:[{profile:made},{profile:lead}]}),row(aleem,{folder:folder(aleem)})],{fail:`record_shared_space ${rs}`});
 const logged=[]; const error=console.error; console.error=(...args)=>{ logged.push(args.join(' ')); };
 try { assert.deepEqual(await withDriver(DRIVER,answering(db.log),()=>keepSharedSkills(db,{})),{made:0,written:1,shared:1}); }
 finally { console.error=error; }
 assert.deepEqual(db.log,['shared_skills_work',`provide ${space(rs)}`,`record_shared_space ${rs}`,
  `write ${space(aleem)} company-knowledge`,`share ${aleemLead} ${folder(aleem)} company-knowledge`,`record_shared_skills ${aleemLead}`]);
 assert.deepEqual(logged,[`Shared Skills not kept: ${rs} record_shared_space refused`]);

 const ok=drivenDatabase([row(rs,{profiles:[{profile:made},{profile:lead}]})]);
 await withDriver(DRIVER,answering(ok.log,{share:profile=>profile===made?'refused':'shared'}),()=>keepSharedSkills(ok,{}));
 assert.deepEqual(ok.log,['shared_skills_work',`provide ${space(rs)}`,`record_shared_space ${rs}`,`write ${space(rs)} company-knowledge`,
  `share ${made} ${folder(rs)} company-knowledge`,`share ${lead} ${folder(rs)} company-knowledge`,`record_shared_skills ${lead}`],'a profile the Engine did not confirm is not recorded');
 assert.deepEqual(await withDriver(DRIVER,answering(ok.log),()=>withNoEngine(rs,()=>keepSharedSkills(ok,{}))),{made:0,written:0,shared:0});
});

test('no profile is pointed at a folder whose Skill could not be written, and a lost space or Skill is forgotten', async () => {
 // Each pass with its own memory: a row another test kept is no reason to skip this one.
 const fresh=()=>({memory:{marks:new Map(),drift:0}});
 for(const state of ['failed','refused','unreachable']) {
  const db=drivenDatabase([row(rs,{folder:folder(rs)})]);
  await withDriver(DRIVER,answering(db.log,{write:()=>state}),()=>keepSharedSkills(db,fresh()));
  assert.deepEqual(db.log,['shared_skills_work',`write ${space(rs)} company-knowledge`],state);
 }
 const lostSpace=drivenDatabase([row(rs,{folder:folder(rs)})]);
 await withDriver(DRIVER,answering(lostSpace.log,{write:()=>'missing'}),()=>keepSharedSkills(lostSpace,fresh()));
 assert.deepEqual(lostSpace.log,['shared_skills_work',`write ${space(rs)} company-knowledge`,`forget_shared_space ${rs}`]);
 const lostSkill=drivenDatabase([row(rs,{folder:folder(rs),profiles:[{profile:made},{profile:lead}]})]);
 await withDriver(DRIVER,answering(lostSkill.log,{share:()=>'missing'}),()=>keepSharedSkills(lostSkill,fresh()));
 assert.deepEqual(lostSkill.log,['shared_skills_work',`write ${space(rs)} company-knowledge`,`share ${made} ${folder(rs)} company-knowledge`,`forget_shared_space ${rs}`]);
});

test('the driver asks the Engine about reserved names only, and a refused key is refused', async () => {
 const fake=await bothServing();
 try {
  const hermes=install(fake);
  assert.deepEqual(await provideSharedSpace(hermes,{name:'co-'+hex(rs)}),{state:'failed',folder:null});
  assert.deepEqual(await provideSharedSpace(hermes,{name:'default'}),{state:'failed',folder:null});
  assert.deepEqual(await writeSharedSkill(hermes,{space:lead,name:'company-knowledge',content:'x'}),{state:'failed'});
  for(const profile of [space(rs),'default','writer']) assert.deepEqual(await shareSkills(hermes,{profile,folder:folder(rs),skill:'company-knowledge'}),{state:'failed'},profile);
  for(const profile of [space(rs),'default','writer']) assert.deepEqual(await releaseSharedSkill(hermes,{profile,skill:'team-lessons'}),{state:'failed'},profile);
  assert.deepEqual(fake.settings.managementRequests,[]);
  const refused={...hermes,key:'wrong-key'};
  assert.deepEqual(await provideSharedSpace(refused,{name:space(rs)}),{state:'refused',folder:null});
  assert.deepEqual(await writeSharedSkill(refused,{space:space(rs),name:'company-knowledge',content:'x'}),{state:'refused'});
  assert.deepEqual(await shareSkills(refused,{profile:lead,folder:folder(rs),skill:'company-knowledge'}),{state:'refused'});
  assert.deepEqual(await releaseSharedSkill(refused,{profile:lead,skill:'team-lessons'}),{state:'refused'});
  assert.deepEqual(await provideSharedSpace({...hermes,address:'http://8.8.8.8:8642',managementAddress:undefined},{name:space(rs)}),{state:'unreachable',folder:null});
 } finally { await fake.close(); }
});
