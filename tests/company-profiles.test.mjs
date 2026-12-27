import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing, withDriver, withNoEngine } from './engine-records.mjs';
import { readFileSync } from 'node:fs';
import { profileConfig, companyProfile } from '../lib/agent-toolsets.mjs';
import { provideProfile, readToolsets } from '../lib/engine/agents.mjs';
import { readConfig } from '../lib/engine/config.mjs';
import { readSignIns, startSignIn, pollSignIn, cancelSignIn, disconnectSignIn, readSubscriptionAccounts, readAccountStates, readKeysOut, removeSubscriptionAccount, removeProviderKey } from '../lib/engine/providers.mjs';
import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';
import { prepareApp } from '../lib/engine/apps.mjs';
import { readLimits, readPoolLimits } from '../lib/engine/models.mjs';
import { keepCompanyProfiles, keepLeadSouls, leadSoul, baselineSoul } from '../lib/company-profiles.mjs';
import { knowledgeSkill } from '../lib/company-knowledge-skill.mjs';
import { hermesEngine as engineFor } from '../lib/engine/contract.mjs';
import { changeCompanySignIn, readCompanyKeysOut, readCompanySignIns } from '../lib/company-sign-in.mjs';
import { measuredRead } from '../lib/settings-part-kept.mjs';
import { agentsAnswering } from '../lib/agents-answering.mjs';
import { describeEntry } from '../lib/activity-log.mjs';
import { i18n } from '../lib/i18n.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { installJob } from './install-job.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'provide':'agents.provide','signIns':'providers.signIns'};

const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
// One fake Engine serving both Companies, as each one's record names it; with none, neither has an Engine.
const bothServing=async()=>{ const fake=await engineServing(two); engineRecord(three,fake); return fake; };
const noEngines=(/** @type {()=>Promise<any>} */ work)=>withNoEngine(two,()=>withNoEngine(three,work));
const [two,three]=['10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003'];

// The voice an Agent that saved none is given (#4758).
const voiced={tts:{edge:{voice:'en-US-AvaMultilingualNeural'}}};
test('the driver makes a company profile with its key, its start folder and its voice, and nothing else is written into it', async () => {
 const fake=await bothServing();
 try {
  const name=companyProfile(two);
  const made=await provideProfile(install(fake),{name,soul:'Work for one company.',config:profileConfig(name)});
  assert.equal(made.state,'configured');
  const profile=fake.settings.profiles.get(name);
  assert.equal(profile.key,'test-only-key');
  // gtmworks writes what is an Agent's own once, its start folder and a voice that reads Arabic (#4758): every Agent's tools, approvals and Screen are the
  // install's managed configuration's (ADR 0040), so no profile write states them and nothing is read back.
  assert.deepEqual(profile.config,{terminal:{cwd:`/work/${name}`},...voiced});
  // A new profile is made, never cloned from another one, so it starts with no memory of its own.
  const created=fake.settings.managementRequests.find(request=>request.method==='POST'&&request.path==='/api/profiles');
  assert.deepEqual(Object.keys(created.body).sort(),['name','soul']);
  assert.deepEqual(fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`),
   ['POST /api/profiles',`GET /api/skills?profile=${name}`,`PUT /api/env?profile=${name}`,`GET /api/config?profile=${name}&include_defaults=false`,`PUT /api/config?profile=${name}`]);
  // Asking again finishes the same profile (the name is reserved for that company).
  assert.equal((await provideProfile(install(fake),{name,soul:'Again.',config:profileConfig(name)})).state,'configured');
  assert.equal((await readToolsets({address:fake.address,profile:name,key:'wrong'})).state,'refused');
  assert.equal((await provideProfile({...install(fake),key:'wrong'},{name:'co-x',soul:'',config:profileConfig('co-x')})).state,'refused');
  assert.equal((await provideProfile(install(fake),{name:'Bad Name',soul:'',config:profileConfig('bad')})).state,'failed');
 } finally { await fake.close(); }
});

test('a capacity profile can be made without the Engine\'s bundled Skills, as the install job measures (#126)', async () => {
 const fake=await bothServing();
 try {
  const name=`ag-${'1'.repeat(32)}`;
  const without=await provideProfile(install(fake),{name,soul:'Capacity.',config:profileConfig(name),noSkills:true});
  assert.equal(without.state,'configured');
  const created=fake.settings.managementRequests.find(request=>request.method==='POST'&&request.path==='/api/profiles');
  assert.deepEqual(Object.keys(created.body).sort(),['name','no_skills','soul']);
  assert.equal(created.body.no_skills,true);
  // The default stays as it was: the bundled Skills are copied into every other new profile.
  const other=`ag-${'2'.repeat(32)}`;
  await provideProfile(install(fake),{name:other,soul:'Capacity.',config:profileConfig(other)});
  const bodies=fake.settings.managementRequests.filter(request=>request.method==='POST'&&request.path==='/api/profiles').map(request=>request.body);
  assert.ok(!('no_skills' in bodies.at(-1)));
 } finally { await fake.close(); }
});

// #5072: the Engine makes the profile, then seeds its Skills, and answers ok when only the second failed.
test('an Agent the Engine made without its built-in Skills is not configured, the log says why with no secret, and the next call finishes it', async t => {
 const fake=await bothServing();
 const logged=[]; t.mock.method(console,'error',(...words)=>{ logged.push(words.join(' ')); });
 try {
  const name=`ag-${'3'.repeat(32)}`;
  const provide=(/** @type {object} */ more={})=>provideProfile(install(fake),{name,soul:'Write.',config:profileConfig(name),...more});
  const installs=()=>fake.settings.managementRequests.filter(request=>request.path.startsWith('/api/skills/hub/install')).map(request=>request.body.identifier);
  fake.settings.skillSeedFails='Skill seeding timed out (60s) with test-only-key';
  assert.equal((await provide()).state,'failed');
  assert.equal(fake.settings.profiles.get(name).key,null,'nothing more is written into it');
  const said=logged.filter(line=>line.includes(name));
  assert.equal(said.length,1);
  assert.match(said[0],/Skill seeding timed out \(60s\)/);
  assert.doesNotMatch(said[0],/test-only-key/);
  // The Engine cannot give the Skill either: still not configured.
  fake.settings.builtInSkills.set('default',new Set(['hermes-agent']));
  assert.equal((await provide()).state,'failed');
  fake.settings.builtInSkills.set('default',new Set(['hermes-agent','humanizer','sdlc-review']));
  fake.settings.builtInSkills.set(name,new Set());
  const before=installs().length;
  assert.equal((await provide()).state,'configured');
  assert.deepEqual(installs().slice(before),['humanizer','hermes-agent','sdlc-review'].map(skill=>`NousResearch/hermes-agent/skills/${skill}`),'each by a name that never reaches the hub');
  assert.equal((await provide()).state,'configured');
  assert.equal(installs().length,before+3,'a finished profile is only read');
  // One that asked for none is made as before, seeding failed or not.
  const bare=`ag-${'4'.repeat(32)}`;
  assert.equal((await provide({name:bare,config:profileConfig(bare),noSkills:true})).state,'configured');
  assert.equal(installs().length,before+3);
 } finally { await fake.close(); }
});

// A service-role client stand-in for the worker: the work the database lists (company_profile_make_work), and the calls
// the worker makes. A row is listed while its shared space or its profile is not made, or while it is to be attached;
// "made" is the one flag (#1057).
function workerDatabase(rows,{failRecord=false}={}) {
 const calls=[];
 return {calls,rows,rpc:async(name,args)=>{
  calls.push({name,args});
  if(name==='company_profile_make_work') return {data:rows.filter(row=>row.attach||!row.made||!row.space_made).map(row=>({...row})),error:null};
  if(name==='record_shared_space') { const row=rows.find(found=>found.company_id===args.c); row.space_made=true; row.folder=args.folder; return {data:args.folder,error:null}; }
  if(name==='record_company_profile_made') {
   if(failRecord) return {data:null,error:{message:'record failed'}};
   const row=rows.find(found=>found.company_id===args.c); row.made=true; return {data:null,error:null};
  }
  if(name==='attach_company_profile') { const row=rows.find(found=>found.company_id===args.c); row.attach=false; return {data:true,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 }};
}
const row=(company,extra={})=>({company_id:company,profile:companyProfile(company),made:false,space_made:false,attach:true,...extra});
const spaceOf=company=>`cs-${company.replaceAll('-','')}`;
const folderOf=company=>`/opt/data/profiles/${spaceOf(company)}/skills`;
// What a Company's own profile holds once made: its start folder and the one line that reads its shared Skills folder.
const madeConfig=company=>({...profileConfig(companyProfile(company)),...voiced,skills:{external_dirs:[folderOf(company)]}});

test('two companies get two different profiles, each made after its own shared space and reading it, before either is attached', async () => {
 const fake=await bothServing();
 try {
  const db=workerDatabase([row(two),row(three)]);
  const done=await keepCompanyProfiles(db,{});
  assert.deepEqual(done,{spaces:2,provided:2,attached:2});
  const profiles=[companyProfile(two),companyProfile(three)];
  assert.deepEqual([...fake.settings.profiles.keys()].sort(),[...profiles,spaceOf(two),spaceOf(three)].sort());
  for(const company of [two,three]) {
   const name=companyProfile(company);
   assert.deepEqual(fake.settings.profiles.get(name).config,madeConfig(company),'what is its own: its start folder and its shared Skills line');
   assert.ok(fake.settings.skillLocks.has(`${name}:company-knowledge`),'and its own lock on the Company knowledge');
   assert.ok(fake.settings.skillLocks.has(`${spaceOf(company)}:company-knowledge`),'the space holds it locked too');
   assert.equal(fake.settings.skills.get(spaceOf(company)).get('company-knowledge'),knowledgeSkill({}),'made empty');
  }
  const names=db.calls.map(call=>call.name);
  assert.deepEqual(names,['company_profile_make_work','record_shared_space','record_company_profile_made','attach_company_profile','record_shared_space','record_company_profile_made','attach_company_profile']);
  const attached=db.calls.filter(call=>call.name==='attach_company_profile');
  assert.deepEqual(attached.map(call=>call.args.c),[two,three]);
  // The attach names the Company only: the key stays in the install's environment (#342).
  for(const call of attached) assert.deepEqual(Object.keys(call.args),['c']);
  // Each company's Runs use its own profile: the attach tested that profile's Run API, not the shared one.
  assert.deepEqual(fake.settings.requests.filter(request=>request.path.endsWith('/health')).map(request=>request.path),profiles.map(name=>`/p/${name}/health`));
  // Nothing is left to do: asking again asks the Engine nothing.
  const asked=fake.settings.managementRequests.length;
  assert.deepEqual(await keepCompanyProfiles(db,{}),{spaces:0,provided:0,attached:0});
  assert.equal(fake.settings.managementRequests.length,asked);
  // #434: a new Company's main Agent starts as the manager of its team.
  for(const name of profiles) assert.equal(fake.settings.profiles.get(name).soul,leadSoul);
 } finally { await fake.close(); }
});

// #1057: a new Company's Engine may not answer yet when the Company is made; its space and profile are made once it does.
test('a Company whose Engine did not answer when it was made gets its space and profile once the Engine answers', async () => {
 const fake=await bothServing();
 try {
  const db=workerDatabase([row(two,{attach:false})]);
  assert.deepEqual(await noEngines(()=>keepCompanyProfiles(db,{})),{spaces:0,provided:0,attached:0},'no Engine record yet');
  // The Company's Engine is recorded but does not answer yet.
  engineRecord(two,{address:'http://127.0.0.1:9',managementAddress:'http://127.0.0.1:9'});
  for(let pass=0;pass<2;pass++) assert.deepEqual(await keepCompanyProfiles(db,{}),{spaces:0,provided:0,attached:0},'an Engine that does not answer fails no pass');
  assert.deepEqual([db.rows[0].space_made,db.rows[0].made],[false,false]);
  engineRecord(two,fake);
  assert.deepEqual(await keepCompanyProfiles(db,{}),{spaces:1,provided:1,attached:0});
  assert.deepEqual(fake.settings.profiles.get(companyProfile(two)).config,madeConfig(two));
 } finally { await fake.close(); }
});

// The space is recorded made before the profile: a profile make that fails is tried again, and the space is not made twice.
test('a space recorded made is not made again, and a profile whose record failed is made again with the same settings', async () => {
 const fake=await bothServing();
 try {
  const db=workerDatabase([row(two,{attach:false})],{failRecord:true});
  const logged=[]; const error=console.error; console.error=(...args)=>{ logged.push(args.join(' ')); };
  try { await keepCompanyProfiles(db,{}); } finally { console.error=error; }
  assert.deepEqual([db.rows[0].space_made,db.rows[0].made],[true,false]);
  assert.deepEqual(logged,[`Company profile not made: ${two} record failed`]);
  const again=workerDatabase(db.rows);
  assert.deepEqual(await keepCompanyProfiles(again,{}),{spaces:0,provided:1,attached:0});
  assert.deepEqual(fake.settings.profiles.get(companyProfile(two)).config,madeConfig(two));
 } finally { await fake.close(); }
});

// Vault decision 0094: a line an Administrator removes by hand in the Engine's own dashboard stays removed.
test('with the shared Skills line removed from a made profile by hand, nothing puts it back', async () => {
 const fake=await bothServing();
 try {
  const db=workerDatabase([row(two)]);
  await keepCompanyProfiles(db,{});
  const name=companyProfile(two);
  delete fake.settings.profiles.get(name).config.skills;
  fake.settings.skillLocks.delete(`${name}:company-knowledge`);
  const asked=fake.settings.managementRequests.length;
  for(let pass=0;pass<3;pass++) await keepCompanyProfiles(db,{});
  assert.equal(fake.settings.profiles.get(name).config.skills,undefined,'the line stays removed');
  assert.ok(!fake.settings.skillLocks.has(`${name}:company-knowledge`),'and so does the lock');
  assert.equal(fake.settings.managementRequests.length,asked,'no pass asks the Engine anything');
 } finally { await fake.close(); }
});

// #434: Lead's identity is the manager's. A main Agent whose profile still holds any default gtmworks wrote gets this
// release's, its team's rules section kept; one whose Owner edited the text, or that already has the new one, is left as
// it is (#1128). Each profile read is recorded, so it is read once; one the Engine cannot read is counted pending, for the
// first start to ask again (#1057).
test('the old default soul of a main Agent becomes the manager identity, an edited one is untouched, each profile is checked once', async () => {
 const fake=await bothServing();
 try {
  const companies=['10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000007'];
  for(const company of companies) engineRecord(company,fake);
  const [old,edited,current,lost]=companies.map(companyProfile);
  const rules='<!-- gtmworks:rules -->\n## Rules the team gave you\n- Never use emojis\n<!-- /gtmworks:rules -->\n';
  const profile=soul=>({soul,provider:'auto',model:'',key:'test-only-key',config:{},credentials:{}});
  fake.settings.profiles.set(old,profile(`${baselineSoul}\n${rules}`));
  fake.settings.profiles.set(edited,profile('You write for a bakery in Cairo.'));
  fake.settings.profiles.set(current,profile(leadSoul));
  const calls=[]; const work=companies.map(company=>({company_id:company,profile:companyProfile(company)}));
  const db={rpc:async(name,args)=>{ calls.push([name,args]); return name==='lead_soul_work'?{data:work,error:null}:name==='record_lead_soul'?{data:true,error:null}:{data:null,error:{message:`unexpected ${name}`}}; }};
  const first=await keepLeadSouls(db,{});
  assert.deepEqual([first.upgraded,first.checked],[1,3]);
  assert.equal(fake.settings.profiles.get(old).soul,`${leadSoul}\n${rules}`);
  assert.equal(fake.settings.profiles.get(edited).soul,'You write for a bakery in Cairo.');
  assert.equal(fake.settings.profiles.get(current).soul,leadSoul);
  assert.equal(fake.settings.profiles.has(lost),false);
  assert.deepEqual(calls.filter(([name])=>name==='record_lead_soul').map(([,args])=>args),companies.slice(0,3).map(company=>({c:company,engine_profile:companyProfile(company)})));
  assert.notEqual(leadSoul,baselineSoul);
  assert.match(leadSoul,/manage/);
  // #1128: the standing instructions message the Agent whose job it is, do the job in a person's private chat, and make no
  // Card; the rule on Cards is the plugin's section, and the approval rule has lived there since #1056. No Handover tool
  // is named (#1031).
  assert.doesNotMatch(leadSoul,/hand_to_agent|hand over|handover/i);
  assert.match(leadSoul,/message that agent in your team chat/);
  assert.match(leadSoul,/In a person's private chat, do the job yourself, with sub-agents if it needs them/);
  assert.doesNotMatch(leadSoul,/make a Card/i);
  assert.doesNotMatch(leadSoul,/published or spent/i);
  // #885: the main Agent's standing instructions name its plugin's tool, and one still holding the soul before it is
  // given this one, its rules kept.
  assert.match(leadSoul,/gtmworks_make_agent/);
  // #1352: recurring work goes on the Agent that does it, with the plugin's routine tool, never on the main Agent itself.
  assert.match(leadSoul,/For recurring work, then put its schedule on that agent with the gtmworks_add_routine tool, never on yourself/);
  const again={rpc:async(name,args)=>name==='lead_soul_work'?{data:[{company_id:companies[2],profile:current}],error:null}:db.rpc(name,args)};
  // Each default gtmworks ever wrote is replaced by this release's, its rules kept: the manager's before #885, the one
  // before #1031 (which named the Handover's tool), and the one before #1128 (a Card from a private chat, and the
  // approval rule in its own words).
  const before='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, hand it to that agent with hand_to_agent. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
  const handover='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, hand it to that agent with hand_to_agent. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
  const cards='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, give it to that agent: in your team chat, message that agent for something quick, and make a Card on the board for that agent for work that needs a record; in a person\'s private chat, make a Card. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft. Nothing is published or spent without a person\'s approval.';
  // #1352: the one before the routine tool, which left where recurring work goes unsaid.
  const makes='You are the main agent of one company in gtmworks, and you manage its team of agents. When a job belongs to an agent on the team, message that agent in your team chat. In a person\'s private chat, do the job yourself, with sub-agents if it needs them. When recurring or specialist work comes up that no agent on the team does, offer to make an agent for it. When the person says yes, make it with the gtmworks_make_agent tool (find it with your tool search): give the new agent\'s name, what it does in one sentence, and its first instructions, written for that agent. The tool says when only an Administrator can make one; then tell the person so. Do small one-off jobs yourself: you read, research and draft.';
  for(const old of [before,handover,cards,makes]) {
   fake.settings.profiles.set(current,profile(`${old}\n${rules}`));
   assert.deepEqual(await keepLeadSouls(again,{}),{upgraded:1,checked:1,pending:0});
   assert.equal(fake.settings.profiles.get(current).soul,`${leadSoul}\n${rules}`);
  }
  for(const company of companies) engineRecord(company,null);
  assert.deepEqual(await keepLeadSouls(db),{upgraded:0,checked:0,pending:4},'with no Engine, nothing is checked and every profile is asked again');
 } finally { await fake.close(); }
});

test('the sign-in driver passes on states, a code and an https link, never a credential', async () => {
 const fake=await bothServing();
 try {
  const name=companyProfile(two);
  await provideProfile(install(fake),{name,soul:'',config:profileConfig(name)});
  const target={...install(fake),profile:name};
  // Hermes lets a profile with no credential of its own use the default profile's: `root` says so, and it is never
  // reported as a sign-in of the profile's own.
  fake.settings.defaultCredentials['openai-codex']='root-codex-token';
  assert.deepEqual((await readSignIns(target)).signIns['openai-codex'],{connected:false,root:true,flow:'device_code'});
  delete fake.settings.defaultCredentials['openai-codex'];
  assert.deepEqual(await readSignIns(target),{state:'found',signIns:{'openai-codex':{connected:false,root:false,flow:'device_code'},anthropic:{connected:false,root:false,flow:'external'}}});
  const started=await startSignIn(target,'openai-codex');
  assert.equal(started.state,'started');
  assert.equal(started.code,'ABCD-1234');
  assert.equal(started.link,'https://auth.provider.test/codex/device');
  assert.deepEqual(await pollSignIn(target,'openai-codex',started.session),{state:'pending'});
  // Another company's profile cannot follow this sign-in.
  await provideProfile(install(fake),{name:companyProfile(three),soul:'',config:profileConfig(companyProfile(three))});
  assert.equal((await pollSignIn({...target,profile:companyProfile(three)},'openai-codex',started.session)).state,'failed');
  fake.settings.approve(started.session);
  assert.deepEqual(await pollSignIn(target,'openai-codex',started.session),{state:'approved'});
  const read=await readSignIns(target);
  assert.equal(read.signIns['openai-codex'].connected,true);
  const credential=fake.settings.profiles.get(name).credentials['openai-codex'];
  assert.ok(credential);
  // The credential is stored in that company's profile only, and no answer carries it or its preview.
  assert.equal(fake.settings.defaultCredentials['openai-codex'],undefined);
  assert.doesNotMatch(JSON.stringify([started,read]),new RegExp(credential.slice(-6)));
  assert.deepEqual(await startSignIn(target,'anthropic'),{state:'terminal_only',session:null,code:null,link:null,expiresIn:null,interval:null});
  assert.deepEqual(await disconnectSignIn(target,'openai-codex'),{state:'disconnected'});
  assert.equal((await readSignIns(target)).signIns['openai-codex'].connected,false);
  assert.equal(fake.settings.profiles.get(name).credentials['openai-codex'],undefined);
  // Nothing of the profile's own left to remove, or a profile the Engine does not serve, is not a failure.
  assert.deepEqual(await disconnectSignIn(target,'openai-codex'),{state:'nothing'});
  assert.deepEqual(await disconnectSignIn({...target,profile:'ag-a0000000000000000000000000000009'},'openai-codex'),{state:'nothing'});
  const again=await startSignIn(target,'openai-codex');
  assert.deepEqual(await cancelSignIn(target,again.session),{state:'cancelled'});
  assert.deepEqual(await pollSignIn(target,'openai-codex',again.session),{state:'expired'});
  assert.equal((await startSignIn(target,'gemini')).state,'failed');
  assert.equal((await startSignIn({...target,key:'wrong'},'openai-codex')).state,'refused');
  fake.settings.managementStatus=503;
  assert.deepEqual(await disconnectSignIn(target,'openai-codex'),{state:'failed'});
  fake.settings.managementStatus=200;
  // The root profile, given as `default`, is asked with no profile at all, and its sign-in lands there.
  const root=install(fake);
  fake.settings.managementRequests.length=0;
  const atRoot=await startSignIn(root,'openai-codex');
  assert.deepEqual(await pollSignIn(target,'openai-codex',atRoot.session),{state:'failed'},'a company profile cannot follow the root\'s sign-in');
  fake.settings.approve(atRoot.session);
  assert.deepEqual(await pollSignIn(root,'openai-codex',atRoot.session),{state:'approved'});
  const readRoot=await readSignIns(root);
  assert.deepEqual([readRoot.signIns['openai-codex'].connected,readRoot.signIns['openai-codex'].root],[true,true],'the root profile itself holds the sign-in');
  assert.ok(fake.settings.defaultCredentials['openai-codex']);
  assert.deepEqual(await disconnectSignIn(root,'openai-codex'),{state:'disconnected'});
  assert.deepEqual(await disconnectSignIn(root,'openai-codex'),{state:'nothing'});
  const cancelled=await startSignIn(root,'openai-codex');
  assert.deepEqual(await cancelSignIn(root,cancelled.session),{state:'cancelled'});
  assert.deepEqual(fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`),[
   'POST /api/providers/oauth/openai-codex/start',`GET /api/providers/oauth/openai-codex/poll/${atRoot.session}?profile=${name}`,
   `GET /api/providers/oauth/openai-codex/poll/${atRoot.session}`,'GET /api/providers/oauth','GET /api/credentials/pool','DELETE /api/providers/oauth/openai-codex','DELETE /api/providers/oauth/openai-codex',
   'POST /api/providers/oauth/openai-codex/start',`DELETE /api/providers/oauth/sessions/${cancelled.session}`]);
 } finally { await fake.close(); }
});

// The person's own session (is_company_owner, company_engine_target, record_subscription_change) and the service role
// reading the key. `agents` are the Company's Agent profiles, the Company's own profile is always named, and `logged`
// is each change the Company's log was asked to record.
function sessions(fake,{owner,agents=[],logFails=false,agentModels=null}) {
 const asked=[]; const logged=[];
 const db={rpc:async(name,args)=>{ asked.push({name,args});
  // The Agents the reader sees, each with its profile, as the Models part reads them (#3406).
  if(name==='company_agent_models'&&agentModels) return {data:agentModels,error:null};
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c),profiles:[companyProfile(args.c),...agents]}],error:null};
  if(name==='record_subscription_change') { logged.push(args); return logFails?{data:null,error:{code:'XX000',message:'the database is down'}}:{data:null,error:null}; }
  return {data:null,error:{message:'unexpected'}}; }};
 // The install's Hermes is the fake (#342): the code reaches it as it reaches the bundled one.
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 return {db,service:{},asked,logged};
}
// The sign-in calls a test answers its own way, as the Engine handle names them.
const SIGNINS={'read':'providers.signIns','start':'providers.startSignIn','poll':'providers.pollSignIn','cancel':'providers.cancelSignIn','disconnect':'providers.disconnectSignIn','accounts':'providers.accounts','accountStates':'providers.accountStates','removeAccount':'providers.removeAccount','keysOut':'providers.keysOut','limits':'models.limits','poolLimits':'models.poolLimits'};
// The fake's management listener is not on port 9119 of the run address, so the driver is pointed at it.
const pointedAt=fake=>{ const at=target=>({...target,managementAddress:fake.managementAddress});
 return {hermes:{address:fake.address,key:'test-only-key'},start:(target,provider)=>startSignIn(at(target),provider),poll:(target,provider,session)=>pollSignIn(at(target),provider,session),
  cancel:(target,session)=>cancelSignIn(at(target),session),disconnect:(target,provider)=>disconnectSignIn(at(target),provider),read:target=>readSignIns(at(target)),
  accounts:(target,options)=>readSubscriptionAccounts(at(target),options),accountStates:target=>readAccountStates(at(target)),keysOut:target=>readKeysOut(at(target)),limits:target=>readLimits(at(target)),poolLimits:target=>readPoolLimits(at(target)),removeAccount:(target,provider,account)=>removeSubscriptionAccount(at(target),provider,account)}; };
const ask=(person,driver,change)=>withDriver(SIGNINS,driver,()=>changeCompanySignIn(person.db,{company:two,provider:'openai-codex',...change}));
const states=read=>read.signIns&&Object.fromEntries(Object.entries(read.signIns).map(([id,found])=>[id,found.state]));
const signInPaths=fake=>fake.settings.managementRequests.filter(request=>request.path.startsWith('/api/providers/oauth/')).map(request=>`${request.method} ${request.path}`);

test('only an Owner starts, follows or removes a company sign-in, checked on the server for every step', async () => {
 const fake=await fakeHermes({managementPort:0});
 try {
  const driver=pointedAt(fake);
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  const member=sessions(fake,{owner:false});
  for(const intent of ['start','poll','cancel','disconnect']) assert.deepEqual(await ask(member,driver,{intent,session:'abcdefgh'}),{status:403,body:{error:'signInNotAllowed'}});
  assert.deepEqual(member.logged,[]);
  assert.equal(fake.settings.signInSessions.size,0,'a member never reaches Hermes');
  // A member still reads whether the company is connected.
  assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanySignIns(member.db,{company:two})),{profile:companyProfile(two),profiles:[companyProfile(two)],signIns:{'openai-codex':{state:'notConnected',flow:'device_code'},anthropic:{state:'notConnected',flow:'external'}},accounts:[]});
  const owner=sessions(fake,{owner:true});
  const started=await ask(owner,driver,{intent:'start'});
  assert.equal(started.status,200);
  assert.deepEqual(Object.keys(started.body).sort(),['code','expiresIn','interval','link','session']);
  const poll=()=>ask(owner,driver,{intent:'poll',session:started.body.session});
  assert.deepEqual(await poll(),{status:200,body:{status:'pending'}});
  fake.settings.approve(started.body.session);
  const approved=await poll();
  assert.equal(approved.status,200);
  assert.equal(approved.body.status,'approved');
  assert.match(String(approved.body.email),/^account-[0-9a-f-]+@example\.com$/,'the finished sign-in names its account email');
  const account=(await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}))).accounts?.[0]?.account;
  assert.ok(account,'the Engine lists the one account');
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect'}),{status:200,body:{status:'disconnected'}});
  assert.equal(fake.settings.defaultCredentials['openai-codex'],undefined);
  // Its place and switch go with it (#619).
  assert.deepEqual(owner.asked.filter(call=>call.name==='forget_provider_order').map(call=>call.args),[{c:two,provider:'openai-codex',account}]);
  assert.deepEqual(owner.logged,[{c:two,provider:'openai-codex',connected:true,session:started.body.session},{c:two,provider:'openai-codex',connected:false,session:null}],'one log row asked for per connect and disconnect');
  assert.deepEqual(await ask(owner,driver,{provider:'anthropic',intent:'start'}),{status:409,body:{error:'signInTerminalOnly'}});
  assert.deepEqual(await ask(owner,driver,{provider:'gemini',intent:'start'}),{status:400,body:{error:'signInInvalid'}});
 } finally { await fake.close(); }
});

test('a second ChatGPT account is added beside the first, each subscription keeps its own id, and one leaves alone (#618)', async () => {
 const fake=await fakeHermes({managementPort:0});
 try {
  const driver=pointedAt(fake);
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  const owner=sessions(fake,{owner:true});
  const read=()=>withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}));
  const signIn=async account=>{
   const {body:{session}}=await ask(owner,driver,{intent:'start'});
   fake.settings.approve(session,account);
   const approved=await ask(owner,driver,{intent:'poll',session});
   assert.equal(approved.status,200);
   assert.equal(approved.body.status,'approved');
   assert.match(String(approved.body.email),/^[^@]+@example\.com$/);
  };
  await signIn('said');
  const first=(await read()).accounts;
  assert.equal(first.length,1);
  await signIn('omar');
  // `gtmworks sign-in claude` beside them: its own pool row.
  fake.settings.defaultPool.anthropic=[{id:'c1a2u3',label:'someone@example.com',auth_type:'oauth',source:'manual:hermes_pkce',priority:0,access_token:'sk-ant-oat01-secret-subscription-9876'}];
  const both=await read();
  assert.deepEqual(both.accounts.map(row=>row.provider),['openai-codex','openai-codex','anthropic'],'two ChatGPT subscriptions and a Claude one, each its own');
  assert.equal(both.accounts[0].account,first[0].account,'the first account kept its id: the second did not replace it');
  assert.equal(new Set(both.accounts.map(row=>row.account)).size,3);
  assert.deepEqual(Object.keys(both.accounts[0]).sort(),['account','exhausted','provider']);
  assert.doesNotMatch(JSON.stringify(both),/codex-token|sk-ant|example\.com|manual:|hermes_pkce|"source"|"index"/,'no credential, preview, label or source leaves the read');
  // Signing the first account in again renews it in place.
  await signIn('said');
  assert.deepEqual((await read()).accounts.map(row=>row.account),both.accounts.map(row=>row.account));
  // #3205: Sign in again on a named account asks with its id, and the approval answers the provider's accounts as the
  // Engine now lists them, so the page sees whether the login was the named account (no new id) or another one (added).
  const again=async(account,login)=>{
   const {body:{session}}=await ask(owner,driver,{intent:'start'});
   fake.settings.approve(session,login);
   return ask(owner,driver,{intent:'poll',session,account});
  };
  const codex=both.accounts.filter(row=>row.provider==='openai-codex').map(row=>row.account);
  assert.deepEqual(await again(codex[0],'said'),{status:200,body:{status:'approved',accounts:codex,email:'said@example.com',emails:{[codex[0]]:'said@example.com',[codex[1]]:'omar@example.com'}}},'the named account signed in again: no new id');
  const other=await again(codex[0],'someone-else');
  assert.equal(other.status,200);
  assert.equal(other.body.accounts.length,3);
  assert.deepEqual(other.body.accounts.slice(0,2),codex,'another login is added beside the named one');
  assert.deepEqual(await ask(owner,driver,{intent:'poll',session:'abcdefgh',account:'not an id'}),{status:400,body:{error:'signInInvalid'}});
  // The other login leaves again, as the Engine would remove it, so the rest of the test reads the two it had.
  fake.settings.defaultPool['openai-codex'].pop();
  // A disconnect of the whole provider would take both accounts: it is refused, and both stay.
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect'}),{status:409,body:{error:'signInAccountNeeded'}});
  assert.equal((await read()).accounts.length,3);
  // A Manager removes nothing; the Owner removes the second ChatGPT account and the first stays connected.
  const manager=sessions(fake,{owner:false});
  assert.deepEqual(await ask(manager,driver,{intent:'disconnect',account:both.accounts[1].account}),{status:403,body:{error:'signInNotAllowed'}});
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect',account:'not an id'}),{status:400,body:{error:'signInInvalid'}});
  assert.deepEqual(await ask(owner,driver,{intent:'start',account:both.accounts[1].account}),{status:400,body:{error:'signInInvalid'}});
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect',account:both.accounts[1].account}),{status:200,body:{status:'disconnected'}});
  const after=await read();
  assert.deepEqual(after.accounts.map(row=>row.account),[both.accounts[0].account,both.accounts[2].account]);
  assert.equal(after.signIns['openai-codex'].state,'connected');
  assert.ok(fake.settings.defaultCredentials['openai-codex'],'the first account still serves');
  assert.ok(fake.settings.managementRequests.some(request=>request.method==='DELETE'&&request.path==='/api/credentials/pool/openai-codex/2?profile=default'),'the root is named on the removal');
  // An account already gone is no failure.
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect',account:both.accounts[1].account}),{status:200,body:{status:'disconnected'}});
  assert.deepEqual(owner.logged.filter(change=>!change.connected),[{c:two,provider:'openai-codex',connected:false,session:null}],'one removal logged');
  // The Engine finds an account out of quota: the read says so for that account only.
  fake.settings.defaultPool['openai-codex'][0].last_status='exhausted';
  assert.deepEqual((await read()).accounts.map(row=>row.exhausted),[true,false]);
  // #4360: one whose provider ended its sign-in, which the Engine never tries again, is neither out for a while nor working.
  fake.settings.defaultPool['openai-codex'][0].last_status='dead';
  assert.deepEqual((await read()).accounts.map(row=>[row.exhausted,row.dead]),[[false,true],[false,undefined]]);
  fake.settings.defaultPool['openai-codex'][0].last_status='exhausted';
 } finally { await fake.close(); }
});

// #4488: the read says of each account what the Engine would do with it (gtmworks's plugin, account_states.py), as the bell
// does (#4438), never the pool's mark alone: that mark stays after its reset until the next Run clears it.
test('an account whose reset has passed is not out, one its provider refused is signed out, and a mark the Engine said nothing of is not known (#4488)', async () => {
 const fake=await fakeHermes({managementPort:0});
 engineRecord(two,fake);
 try {
  const driver=pointedAt(fake);
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  const row=(id,more)=>({id,label:id,auth_type:'oauth',source:'manual:device_code',priority:0,access_token:`token-${id}`,...more});
  const now=Date.now()/1000;
  fake.settings.defaultPool['openai-codex']=[row('back',{last_status:'exhausted',resetAt:now-60}),row('used',{last_status:'exhausted',resetAt:now+3600}),
   row('refused',{last_status:'exhausted',errorCode:401}),row('dead',{last_status:'dead'}),row('fine')];
  const member=sessions(fake,{owner:false});
  const read=async()=>(await withDriver(SIGNINS,driver,()=>readCompanySignIns(member.db,{company:two}))).accounts;
  const provider='openai-codex';
  assert.deepEqual(await read(),[{provider,account:'back',exhausted:false},{provider,account:'used',exhausted:true},{provider,account:'refused',exhausted:false,dead:true},
   {provider,account:'dead',exhausted:false,dead:true},{provider,account:'fine',exhausted:false}]);
  // An Engine whose plugin does not answer the route: an account with no mark still works, and a marked one is not known.
  fake.settings.pluginRouteGone=true;
  assert.deepEqual((await read()).map(found=>[found.account,found.dead??found.exhausted]),[['back',null],['used',null],['refused',null],['dead',true],['fine',false]]);
  // One whose plugin is an earlier release's says so of each account it leaves not known (#4491).
  fake.settings.pluginRouteGone=false; fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['GET /account-states']}; forgetOlderPlugins();
  assert.deepEqual((await read()).map(found=>[found.account,found.stateOlder]),[['back',true],['used',true],['refused',true],['dead',undefined],['fine',undefined]]);
 } finally { await fake.close(); }
});

test('the ChatGPT sign-in the Engine took out of its pool reads as signed out until it is signed in again or removed (#4488)', async () => {
 const fake=await fakeHermes({managementPort:0});
 engineRecord(two,fake);
 try {
  const driver=pointedAt(fake);
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  const owner=sessions(fake,{owner:true});
  const read=()=>withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}));
  const lost={state:'notConnected',flow:'device_code',dead:true};
  fake.settings.lostSignIns.add('openai-codex');
  const gone=await read();
  assert.deepEqual([gone.signIns['openai-codex'],gone.signIns.anthropic,gone.accounts],[lost,{state:'notConnected',flow:'external'},[]]);
  // Signed in again, the account is back in the pool.
  const {body:{session}}=await ask(owner,driver,{intent:'start'});
  fake.settings.approve(session);
  assert.equal((await ask(owner,driver,{intent:'poll',session})).body.status,'approved');
  const back=await read();
  assert.deepEqual([back.signIns['openai-codex'],back.accounts.length],[{state:'connected',flow:'device_code'},1]);
  // Beside another account of its provider it is not said: a new sign-in is then added beside that one and the Engine keeps
  // its mark, so it would read as signed out for good.
  fake.settings.lostSignIns.add('openai-codex');
  assert.deepEqual((await read()).signIns['openai-codex'],{state:'connected',flow:'device_code'});
  // Removed, it is gone, and the name, place and switch of every account the root held of its provider with it, never the key's.
  owner.db.from=()=>({select:()=>({eq:async()=>({data:['openai-codex:old','openai-codex:older','openai-codex:key','anthropic:c1'].map(key=>({provider:key.split(':')[0],account:key.split(':')[1],place:null,enabled:false})),error:null})})});
  delete fake.settings.defaultPool['openai-codex']; delete fake.settings.defaultCredentials['openai-codex'];
  assert.deepEqual((await read()).signIns['openai-codex'],lost);
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect'}),{status:200,body:{status:'disconnected'}});
  assert.deepEqual((await read()).signIns['openai-codex'],{state:'notConnected',flow:'device_code'});
  assert.deepEqual(owner.asked.filter(call=>call.name==='forget_provider_order').map(call=>call.args.account),['old','older']);
 } finally { await fake.close(); }
});

const agentProfile='ag-a0000000000000000000000000000001';
test('the Owner signs the Company in once on the root profile of its own Engine, and an Agent profile with none of its own can then answer', async () => {
 const fake=await fakeHermes({managementPort:0});
 try {
  const driver=pointedAt(fake);
  fake.settings.seedModel={provider:'openai-codex',model:'gpt-5.5'};
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  const engine=engineFor(install(fake));
  const provideWriter=()=>engine.provideAgent({name:agentProfile,instructions:'Write.'});
  assert.deepEqual(await provideWriter(),{state:'noModel'},'no sign-in yet');
  const owner=sessions(fake,{owner:true,agents:[agentProfile]});
  const read=()=>withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}));
  assert.deepEqual(await read(),{profile:companyProfile(two),profiles:[companyProfile(two),agentProfile],signIns:{'openai-codex':{state:'notConnected',flow:'device_code'},anthropic:{state:'notConnected',flow:'external'}},accounts:[]});
  fake.settings.managementRequests.length=0;
  const started=await ask(owner,driver,{intent:'start'});
  assert.equal(started.status,200);
  const {session}=started.body;
  assert.equal(fake.settings.signInSessions.get(session).profile,'default');
  assert.deepEqual(await ask(owner,driver,{intent:'poll',session}),{status:200,body:{status:'pending'}});
  fake.settings.approve(session);
  const approved=await ask(owner,driver,{intent:'poll',session});
  assert.equal(approved.status,200);
  assert.equal(approved.body.status,'approved');
  assert.match(String(approved.body.email),/^account-[0-9a-f-]+@example\.com$/);
  assert.deepEqual(signInPaths(fake),['POST /api/providers/oauth/openai-codex/start',`GET /api/providers/oauth/openai-codex/poll/${session}`,`GET /api/providers/oauth/openai-codex/poll/${session}`],'every sign-in request names no profile: the root');
  assert.ok(fake.settings.defaultCredentials['openai-codex']);
  assert.equal(fake.settings.profiles.get(companyProfile(two)).credentials['openai-codex'],undefined);
  assert.deepEqual(states(await read()),{'openai-codex':'connected',anthropic:'notConnected'});
  assert.deepEqual(owner.logged,[{c:two,provider:'openai-codex',connected:true,session}]);
  // The Engine lends the root's sign-in to a profile with none of its own.
  assert.deepEqual(await provideWriter(),{state:'provided'});
  assert.deepEqual(fake.settings.profiles.get(agentProfile).credentials,{});
  // Claude is the install's command, run on the root profile.
  assert.deepEqual(await ask(owner,driver,{provider:'anthropic',intent:'start'}),{status:409,body:{error:'signInTerminalOnly'}});
  const cancelled=await ask(owner,driver,{intent:'start'});
  assert.deepEqual(await ask(owner,driver,{intent:'cancel',session:cancelled.body.session}),{status:200,body:{status:'cancelled'}});
  assert.equal(fake.settings.signInSessions.has(cancelled.body.session),false);
 } finally { await fake.close(); }
});

test('a Claude subscription in the root profile\'s credential pool is the Company\'s; an API key is never a sign-in, and each outlives the other\'s removal (#438)', async () => {
 const fake=await fakeHermes({managementPort:0});
 try {
  const driver=pointedAt(fake);
  for(const name of [companyProfile(two),agentProfile]) await provideProfile(install(fake),{name,soul:'',config:profileConfig(name)});
  const owner=sessions(fake,{owner:true,agents:[agentProfile]});
  const read=()=>withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}));
  // The API key the Owner gave first: the Engine reports Claude logged in on the Agents' profiles, from env_var.
  const key='sk-ant-api03-known-key-0123456789';
  for(const name of [companyProfile(two),agentProfile]) fake.settings.profiles.get(name).env={ANTHROPIC_API_KEY:key};
  assert.deepEqual(states(await read()),{'openai-codex':'notConnected',anthropic:'notConnected'},'a key is not a subscription');
  // `gtmworks sign-in claude`: an OAuth row in the root's pool, which the Engine's own Claude status does not see.
  const token='sk-ant-oat01-known-subscription-0123456789';
  fake.settings.defaultPool.anthropic=[{id:'a1b2c3',label:'anthropic-oauth-1',auth_type:'oauth',source:'manual:hermes_pkce',priority:0,access_token:token}];
  const both=await read();
  assert.deepEqual(states(both),{'openai-codex':'notConnected',anthropic:'connected'});
  assert.doesNotMatch(JSON.stringify(both),new RegExp(`${token.slice(-4)}|${key.slice(-4)}|hermes_pkce|env_var`),'no credential, preview or source leaves the read');
  // Removing the key, as Settings removes it, leaves the subscription.
  const space=`cs-${companyProfile(two).slice(3)}`;
  fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{},env:{ANTHROPIC_API_KEY:key}});
  assert.equal((await removeProviderKey(install(fake),{space,profiles:[companyProfile(two),agentProfile],provider:'anthropic'})).state,'removed');
  for(const name of [space,companyProfile(two),agentProfile]) assert.equal(fake.settings.profiles.get(name).env.ANTHROPIC_API_KEY,undefined,name);
  assert.ok(fake.settings.defaultPool.anthropic);
  assert.equal((await read()).signIns.anthropic.state,'connected');
  // Disconnect removes the subscription and leaves the key: a profile whose Claude is its key has nothing to remove.
  for(const name of [companyProfile(two),agentProfile]) fake.settings.profiles.get(name).env={ANTHROPIC_API_KEY:key};
  assert.deepEqual(await ask(owner,driver,{provider:'anthropic',intent:'disconnect'}),{status:200,body:{status:'disconnected'}});
  assert.equal(fake.settings.defaultPool.anthropic,undefined);
  assert.equal(fake.settings.profiles.get(companyProfile(two)).env.ANTHROPIC_API_KEY,key);
  assert.deepEqual(states(await read()),{'openai-codex':'notConnected',anthropic:'notConnected'});
  assert.deepEqual(owner.logged.map(change=>[change.provider,change.connected]),[['anthropic',false]]);
  // A token the Engine seeded from outside its own store is no sign-in the Company can remove, so it is not one.
  fake.settings.defaultPool.anthropic=[{id:'d4e5f6',label:'claude_code',auth_type:'oauth',source:'claude_code',priority:0,access_token:token}];
  assert.equal((await read()).signIns.anthropic.state,'notConnected');
  // A root whose Claude reads as a key refuses the Disconnect: that is a failure, never a removal (the sign-in may stay).
  fake.settings.defaultPool.anthropic=[{id:'a1b2c3',label:'anthropic-oauth-1',auth_type:'oauth',source:'manual:hermes_pkce',priority:0,access_token:token}];
  fake.settings.defaultEnv.ANTHROPIC_API_KEY=key;
  assert.deepEqual(await ask(owner,driver,{provider:'anthropic',intent:'disconnect'}),{status:502,body:{error:'signInFailed'}});
  assert.ok(fake.settings.defaultPool.anthropic);
  delete fake.settings.defaultEnv.ANTHROPIC_API_KEY;
  // A pool the Engine cannot read is not taken as no subscription.
  fake.settings.poolFail=true;
  assert.equal((await read()).signIns,null);
 } finally { await fake.close(); }
});

test('an older sign-in in the Company profile serves the main Agent only; Disconnect removes it, the root\'s and its Agents\', and no other Company\'s', async () => {
 const fake=await fakeHermes({managementPort:0});
 try {
  const driver=pointedAt(fake);
  for(const name of [companyProfile(two),agentProfile,companyProfile(three)]) await provideProfile(install(fake),{name,soul:'',config:profileConfig(name)});
  const credentials=name=>fake.settings.profiles.get(name).credentials;
  credentials(companyProfile(two))['openai-codex']='company-codex-token';
  credentials(agentProfile)['openai-codex']='agent-codex-token';
  credentials(companyProfile(three))['openai-codex']='other-company-token';
  const owner=sessions(fake,{owner:true,agents:[agentProfile]});
  const read=()=>withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}));
  assert.deepEqual(states(await read()),{'openai-codex':'mainAgentOnly',anthropic:'notConnected'});
  const started=await ask(owner,driver,{intent:'start'});
  fake.settings.approve(started.body.session);
  const approved=await ask(owner,driver,{intent:'poll',session:started.body.session});
  assert.equal(approved.status,200);
  assert.equal(approved.body.status,'approved');
  assert.match(String(approved.body.email),/^account-[0-9a-f-]+@example\.com$/);
  assert.deepEqual(states(await read()),{'openai-codex':'connected',anthropic:'notConnected'});
  assert.equal(credentials(companyProfile(two))['openai-codex'],'company-codex-token','the older sign-in is kept until the Owner disconnects');
  fake.settings.managementRequests.length=0;
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect'}),{status:200,body:{status:'disconnected'}});
  assert.deepEqual(signInPaths(fake),['DELETE /api/providers/oauth/openai-codex',`DELETE /api/providers/oauth/openai-codex?profile=${companyProfile(two)}`,`DELETE /api/providers/oauth/openai-codex?profile=${agentProfile}`]);
  assert.deepEqual([fake.settings.defaultCredentials['openai-codex'],credentials(companyProfile(two))['openai-codex'],credentials(agentProfile)['openai-codex']],[undefined,undefined,undefined]);
  assert.equal(credentials(companyProfile(three))['openai-codex'],'other-company-token');
  assert.deepEqual(states(await read()),{'openai-codex':'notConnected',anthropic:'notConnected'});
  assert.deepEqual(owner.logged.map(change=>[change.provider,change.connected]),[['openai-codex',true],['openai-codex',false]]);
  // Nothing left anywhere: Disconnect still answers, and logs nothing more.
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect'}),{status:200,body:{status:'disconnected'}});
  assert.equal(owner.logged.length,2);
  // A profile the Engine cannot reach makes the answer an error, and what the others removed is still logged.
  credentials(companyProfile(two))['openai-codex']='company-codex-token';
  const unreachableAgent={...driver,disconnect:(target,provider)=>target.profile===agentProfile?Promise.resolve({state:'unreachable'}):driver.disconnect(target,provider)};
  credentials(agentProfile)['openai-codex']='agent-codex-token';
  assert.deepEqual(await ask(owner,unreachableAgent,{intent:'disconnect'}),{status:503,body:{error:'signInFailed'}});
  assert.equal(credentials(companyProfile(two))['openai-codex'],undefined);
  assert.deepEqual(owner.logged.map(change=>change.connected),[true,false,false]);
  // The Agent's sign-in that the stopped Disconnect left is still shown, so the Owner can remove it from Settings.
  assert.deepEqual(states(await read()),{'openai-codex':'someAgentsOnly',anthropic:'notConnected'});
  assert.deepEqual(await ask(owner,driver,{intent:'disconnect'}),{status:200,body:{status:'disconnected'}});
  assert.equal(credentials(agentProfile)['openai-codex'],undefined);
  assert.deepEqual(states(await read()),{'openai-codex':'notConnected',anthropic:'notConnected'});
 } finally { await fake.close(); }
});

test('an Administrator reads each subscription account\'s email from the driver and the part; a Manager and a Viewer do not (#4163)', async () => {
 const fake=await fakeHermes({managementPort:0});
 try {
  const driver=pointedAt(fake);
  const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=email=>`${part({alg:'none'})}.${part({['https://'+['api','openai','com'].join('.')+'/profile']:{email},sub:`sub-${email}`})}.sig`;
  fake.settings.defaultPool['openai-codex']=[
   {id:'c0dex1',label:'device_code',auth_type:'oauth',source:'device_code',priority:0,access_token:token('first@example.com')},
   {id:'c0dex2',label:'manual:device_code',auth_type:'oauth',source:'manual:device_code',priority:1,access_token:token('second@example.com')}];
  fake.settings.defaultPool.anthropic=[{id:'c1aude',label:'anthropic-oauth-1',auth_type:'oauth',source:'manual:hermes_pkce',priority:0,access_token:'sk-ant-oat01-token'}];
  fake.settings.claudeProfileEmails.set('sk-ant-oat01-token','claude@example.com');
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  const at={address:fake.address,managementAddress:fake.managementAddress,key:'test-only-key',profile:'default'};
  const admin=await withDriver(SIGNINS,driver,()=>readSubscriptionAccounts(at,{email:true}));
  assert.deepEqual(admin.accounts.map(row=>[row.account,row.email]),[['c0dex1','first@example.com'],['c0dex2','second@example.com'],['c1aude','claude@example.com']]);
  assert.doesNotMatch(JSON.stringify(admin),/codex-token|sk-ant-oat01|device_code|manual:/,'no token, preview or source leaves the driver');
  const plain=await withDriver(SIGNINS,driver,()=>readSubscriptionAccounts(at));
  assert.equal(plain.accounts.every(row=>!('email' in row)),true,'the driver leaves the email out unless asked');
  const owner=sessions(fake,{owner:true});
  const ownerRead=await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,owner:true}));
  assert.deepEqual(ownerRead.accounts?.map(row=>[row.account,row.email]),[['c0dex1','first@example.com'],['c0dex2','second@example.com'],['c1aude','claude@example.com']]);
  for(const role of ['manager','viewer']) {
   const member=sessions(fake,{owner:false});
   const read=await withDriver(SIGNINS,driver,()=>readCompanySignIns(member.db,{company:two,owner:false}));
   assert.equal(read.accounts?.every(row=>!('email' in row)),true,`${role} reads no email in the part's answer`);
   assert.doesNotMatch(JSON.stringify(read),/@example\.com/,`${role} receives no email`);
  }
 } finally { await fake.close(); }
});

test('no credential reaches an answer, a log row or the console, and a log that cannot be written fails no step', async () => {
 const fake=await fakeHermes({managementPort:0});
 const printed=[]; const kept={};
 for(const level of ['log','info','warn','error','debug']) { kept[level]=console[level]; console[level]=(...args)=>{ printed.push(args.map(String).join(' ')); }; }
 try {
  const driver=pointedAt(fake);
  const token='codex-token-known-0123456789abcdef';
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  fake.settings.defaultCredentials['openai-codex']=token;
  fake.settings.profiles.get(companyProfile(two)).credentials['openai-codex']=token;
  const owner=sessions(fake,{owner:true,logFails:true});
  const answers=[await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two}))];
  const started=await ask(owner,driver,{intent:'start'});
  fake.settings.approve(started.body.session);
  answers.push(started,await ask(owner,driver,{intent:'poll',session:started.body.session}));
  const approved=fake.settings.defaultCredentials['openai-codex'];
  answers.push(await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two})),await ask(owner,driver,{intent:'disconnect'}),
   await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two})));
  assert.deepEqual(answers.slice(1,3).map(answer=>answer.status),[200,200]);
  assert.deepEqual(answers[4],{status:200,body:{status:'disconnected'}});
  assert.equal(owner.logged.length,2,'both changes were asked to be logged');
  assert.ok(printed.length>0,'the failed log writes are reported');
  const seen=JSON.stringify([answers,owner.asked,printed]);
  for(const secret of [token,token.slice(-6),approved,approved.slice(-6)]) assert.ok(!seen.includes(secret),secret);
 } finally {
  for(const level of Object.keys(kept)) console[level]=kept[level];
  await fake.close();
 }
});

test('a level change and a move read in the company log', () => {
 const changed=describeEntry({subject:'company',action:'agent_level_changed',details:{old_level:1,new_level:3}});
 assert.deepEqual(changed,{act:['logActAgentLevel'],obj:undefined,from:{key:'agentLevel1'},to:{key:'agentLevel3'},note:undefined});
 assert.deepEqual(describeEntry({subject:'agent',action:'agent_own_profile',details:{agent_name:'Lead'}}).act,['logActAgentOwnProfile']);
 for(const key of ['logActAgentLevel','logActAgentOwnProfile','agentLevel1','agentLevel3','signInTerminalOnly'])
  assert.notEqual(i18n().t(key),key,key);
});

test('the install job proves profiles per company on the pinned release, after the bundled Engine checks', async () => {
 const { load } = await import('js-yaml');
 const install=installJob().steps.map(step=>step.run||'').join('\n');
 const at=text=>{ const found=install.indexOf(text); assert.ok(found>=0,text); return found; };
 assert.ok(at('scripts/check-install-agent.mjs')<at('- prepare < scripts/check-install-profiles.mjs'));
 // The memory the agents area writes after its prepare step (the release areas' own helper, tell_engine, is in the lib).
 const prepare=at('- prepare < scripts/check-install-profiles.mjs');
 const memory=install.indexOf('/opt/data/profiles/$1/memories/MEMORY.md',prepare);
 assert.ok(memory>prepare,'the agents area writes a memory after its prepare step');
 assert.ok(memory<at('- verify "$marker" < scripts/check-install-profiles.mjs'));
 // The work sandbox proof (#393) runs after the Agents it reads exist, and the job reads the host's Docker for where the
 // markers a tool wrote landed: the sandbox's work folder holds them, the Engine's disk does not.
 const sandbox=at('- sandbox "$sandbox_marker" < scripts/check-install-profiles.mjs');
 assert.ok(at('- verify "$marker" < scripts/check-install-profiles.mjs')<sandbox);
 assert.match(install,/docker exec "\$sandbox" cat "\/work\/\$sandbox_marker-file\.txt"/);
 assert.match(install,/docker exec "\$engine_id" sh -ec "test -e \/work\/\$sandbox_marker-/);
 assert.match(install,/an Agent's command runs in the work sandbox/);
 const script=readFileSync('scripts/check-install-profiles.mjs','utf8');
 for(const name of ['disabledToolsets','refusedTools','forbiddenOf','fixedToolsets','profileConfig','profileSettingsDiffer']) assert.ok(script.includes(name),name);
 assert.match(script,/assert\.deepEqual\(forbiddenOf\(enabled\),\[\]/);
 assert.match(script,/own_profile:true/);
 assert.match(script,/assert\.deepEqual\(seen,\[true,false\]\)/);
 // #1058: the second Agent is made on its own profile at creation, and the memory stays with the main Agent.
 assert.match(script,/service\.rpc\('lead_create_agent',\{conversation:first\.conversation,run,call,agent_name:'Install writer',job:'Writes the install check\.',apps:\[\],template:null,instructions:null,own_profile:true\}\)/);
 assert.match(script,/assert\.deepEqual\(after,\[true,false\]\)/);
 // #122, #344, #929: the Owner writes the first company's knowledge; it reaches the first company's Agents only, locked
 // against their edits.
 assert.match(script,/saveKnowledge\(personOf\(first\),\{company:first\.company,part:'voice',opened:'',body:lesson\}\)/);
 assert.match(script,/assert\.deepEqual\(lessons,\[true,true,false,false\]\)/);
 assert.match(script,/assert\.equal\(await skill\(firstEngine,spaceOf\(first\)\),written,'company-knowledge is unchanged'\)/);
 // #126: four Agents in two Companies, each on its own profile, and the marker reaches only the first Company's main Agent.
 assert.match(script,/assert\.equal\(new Set\(profiles\)\.size,4,'each of the four Agents has a profile of its own'\)/);
 assert.match(script,/assert\.deepEqual\(memory,\[true,false,false,false\]\)/);
 assert.match(script,/assert\.deepEqual\(\[await listsSkill\(otherEngine,other\.profile\),await listsSkill\(otherEngine,other\.secondProfile\)\],\[false,false\]/);
});


// #937: a new Agent's profile starts with the main Agent's Fallback model, read from the Engine; nothing stored gives it.
test('a new Agent profile starts with the main Agent\'s Fallback model, and waits when the main Agent cannot be read', async () => {
 const fake=await bothServing();
 try {
  const main=companyProfile(two); const name=`ag-${'b'.repeat(32)}`;
  const chain=[{provider:'anthropic',model:'claude-sonnet-4-6'},{provider:'openrouter',model:'gpt-5.5'}];
  fake.settings.profiles.set(main,{soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config:{fallback_providers:chain},credentials:{}});
  // The main Agent's profile does not answer: the new profile is not confirmed, so the worker makes it again later.
  fake.settings.profileStatus.set(main,503);
  assert.equal((await provideProfile(install(fake),{name,soul:'',config:profileConfig(name),mainAgent:main})).state,'unreachable');
  fake.settings.profileStatus.clear();
  assert.equal((await provideProfile(install(fake),{name,soul:'',config:profileConfig(name),mainAgent:main})).state,'configured');
  assert.deepEqual(fake.settings.profiles.get(name).config.fallback_providers,chain);
  assert.deepEqual(fake.settings.profiles.get(main).config,{fallback_providers:chain},'the main Agent\'s profile is only read');
 } finally { await fake.close(); }
});

// #938: a new Agent's profile starts with the main Agent's default model, read from its profile; nothing stored gives it,
// and the main Agent's profile is only read. #1483: every Agent learns by itself, so a main Agent whose profile still
// holds both write approvals on gives neither, and the new Agent's Engine reads both off (the managed configuration).
test('a new Agent profile starts with the main Agent\'s model, and learns by itself whatever the main Agent\'s profile holds', async () => {
 const fake=await bothServing();
 try {
  const main=companyProfile(two); const name=`ag-${'c'.repeat(32)}`;
  fake.settings.profiles.set(main,{soul:'',provider:'anthropic',model:'claude-sonnet-4-6',key:'test-only-key',config:{memory:{write_approval:true},skills:{write_approval:true}},credentials:{}});
  assert.equal((await provideProfile(install(fake),{name,soul:'',config:profileConfig(name),mainAgent:main})).state,'configured');
  const made=fake.settings.profiles.get(name);
  assert.deepEqual([made.provider,made.model],['anthropic','claude-sonnet-4-6']);
  assert.deepEqual([made.config.memory,made.config.skills?.write_approval],[undefined,undefined],'no write approval is written into the new profile');
  const read=await readConfig({...install(fake),profile:name});
  assert.equal(read.state,'found');
  assert.deepEqual([read.config.memory?.write_approval,read.config.skills?.write_approval],[false,false],'the Engine reads both approvals off for it');
  assert.deepEqual(fake.settings.profiles.get(main).config,{memory:{write_approval:true},skills:{write_approval:true}},'the main Agent\'s profile is only read');
 } finally { await fake.close(); }
});

// #3406: every Agent's profile holds its own copy of the key, and the Engine marks it out only in the pool of the profile
// whose run hit the limit; the shared space runs no model, so its pool is never marked. The quota is read from each
// Agent's own pool, with its reset from that profile's own model list, so Providers says the main Agent is stopped until
// then while an Agent whose pool was never hit still answers.
test('the Providers list reads each Agent\'s own pool, so an Agent the provider stopped is not said to answer', async () => {
  const fake=await fakeHermes({managementPort:0});
  engineRecord(two,fake);
  try {
    const driver=pointedAt(fake);
    const space=spaceOf(two); const main=companyProfile(two); const ads=`ag-${'b'.repeat(32)}`; const watch=`ag-${'c'.repeat(32)}`;
    for(const name of [main,ads,watch]) await provideProfile(install(fake),{name,soul:'',config:profileConfig(name)});
    await provideProfile(install(fake),{name:space,soul:'',config:{}});
    const key=(id,last_status)=>({id,label:id,auth_type:'api_key',source:'env:OPENCODE_GO_API_KEY',priority:0,access_token:`sk-test-${id}-0123456789`,last_status});
    const reset=new Date(Date.now()+2*86400e3).toISOString();
    fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
    for(const name of [main,ads,watch]) fake.settings.profiles.get(name).env={OPENCODE_GO_API_KEY:'sk-test-go-0123456789'};
    fake.settings.profilePools.set(space,{'opencode-go':[key('space',null)]});
    fake.settings.profilePools.set(main,{'opencode-go':[key('lead','exhausted')]});
    fake.settings.profileLimits.set(main,{'opencode-go':reset});
    fake.settings.profilePools.set(ads,{'opencode-go':[key('ads',null)]});
    // A mark the Engine no longer benches by (its reset passed, no run since): its list names no limit, so it is no stop.
    fake.settings.profilePools.set(watch,{'opencode-go':[key('watch','exhausted')]});
    const agentModels=[{agent:'lead',name:'Lead',profile:main},{agent:'ads',name:'Ads',profile:ads},{agent:'watch',name:'Board watch',profile:watch}];
    const owner=sessions(fake,{owner:true,agents:[ads,watch],agentModels});
    const expected={keysOut:['opencode-go'],agentsOut:{lead:{'opencode-go':reset},ads:{},watch:{}}};
    const read=await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true}));
    assert.deepEqual({keysOut:read.keysOut,agentsOut:read.agentsOut},expected);
    assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),expected);
    // What Providers' status says of it.
    const agents=agentModels.map(row=>({id:row.agent,name:row.name,model:'opencode-go/deepseek-v4.1-flash',fallback:{model:null},keysOut:read.agentsOut[row.agent]}));
    const answering=agentsAnswering({agents,accounts:[{provider:'opencode-go',on:true,out:true,key:true}],known:['opencode-go'],limits:{},options:null});
    assert.notEqual(answering.state,'all','not "All agents are answering"');
    assert.deepEqual([answering.state,answering.count,answering.until],['stopped',1,reset]);
    assert.deepEqual(answering.agents.map(row=>[row.id,row.state,row.until]),[['lead','stopped',reset],['ads','answering',null],['watch','answering',null]]);
    // The shared space's pool failing alone leaves the quota read: each Agent's own pool answers it, so the quota is not
    // asked again (#3437).
    fake.settings.poolFailAt.add(space);
    assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),expected);
    fake.settings.poolFailAt.delete(space);
    // An Agent whose own pool cannot be read is not sure, never answering.
    fake.settings.poolFailAt.add(ads);
    const unsure=await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two}));
    assert.equal(unsure.agentsOut.ads,null);
    // #3430: the read says it is incomplete, so Providers asks the quota again on its own until that pool answers.
    assert.deepEqual([unsure.keysOut,unsure.agentsUnread],[['opencode-go'],true]);
    assert.equal((await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true}))).agentsUnread,true);
    // A model list that cannot be read leaves an Agent whose pool marks a key not sure: the mark may be past its reset.
    fake.settings.poolFailAt.delete(ads); fake.settings.modelOptionsFail=true;
    assert.deepEqual((await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two}))).agentsOut,{lead:null,ads:{},watch:null});
    // #4510: an Engine that still runs the plugin of an earlier release says nothing of the accounts: its pools and lists do.
    fake.settings.modelOptionsFail=false; fake.settings.pluginRouteGone=true;
    assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),expected);
    fake.settings.pluginRouteGone=false; fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['GET /account-states']}; forgetOlderPlugins();
    assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),expected,'and as much of one whose revision says so (#4491)');
  } finally { await fake.close(); }
});

// #3430: the Engine can cool one model of a key on every usable entry while the account itself is not benched: the
// profile's own model list says `limit: {scope: "models", models: {<model>: <reset>}}` (credential_pool_model_cooldowns.py
// limit_state). The quota read keeps it for that Agent as `provider/model`, so Providers reads the Agent on that model as
// stopped until the reset, not answering; it never names the key itself out.
test('the Providers list reads a model the Engine cooled in an Agent\'s own pool, so that Agent is stopped until its reset', async () => {
  const fake=await fakeHermes({managementPort:0});
  engineRecord(two,fake);
  try {
    const driver=pointedAt(fake);
    const space=spaceOf(two); const main=companyProfile(two); const ads=`ag-${'b'.repeat(32)}`;
    for(const name of [main,ads]) await provideProfile(install(fake),{name,soul:'',config:profileConfig(name)});
    await provideProfile(install(fake),{name:space,soul:'',config:{}});
    const key=(id,last_status)=>({id,label:id,auth_type:'api_key',source:'env:OPENCODE_GO_API_KEY',priority:0,access_token:`sk-test-${id}-0123456789`,last_status});
    const reset=new Date(Date.now()+2*3600e3).toISOString();
    fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
    fake.settings.providerModels['opencode-go']=['deepseek-v4.1-flash','glm-5'];
    for(const name of [main,ads]) fake.settings.profiles.get(name).env={OPENCODE_GO_API_KEY:'sk-test-go-0123456789'};
    fake.settings.profilePools.set(space,{'opencode-go':[key('space',null)]});
    // Lead's pool marks its key, and its list benches no account: only its model is cooled, until two hours from now.
    fake.settings.profilePools.set(main,{'opencode-go':[key('lead','exhausted')]});
    fake.settings.profileCooldowns.set(main,{'opencode-go':{'deepseek-v4.1-flash':reset}});
    fake.settings.profilePools.set(ads,{'opencode-go':[key('ads',null)]});
    const agentModels=[{agent:'lead',name:'Lead',profile:main},{agent:'ads',name:'Ads',profile:ads}];
    const owner=sessions(fake,{owner:true,agents:[ads],agentModels});
    const expected={keysOut:[],agentsOut:{lead:{'opencode-go/deepseek-v4.1-flash':reset},ads:{}}};
    const read=await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true}));
    assert.deepEqual({keysOut:read.keysOut,agentsOut:read.agentsOut},expected,'the key is not out; Lead\'s model is cooled');
    assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),expected);
    const agents=agentModels.map(row=>({id:row.agent,name:row.name,model:'opencode-go/deepseek-v4.1-flash',fallback:{model:null},keysOut:read.agentsOut[row.agent]}));
    const answering=agentsAnswering({agents,accounts:[{provider:'opencode-go',on:true,out:false,key:true}],known:['opencode-go'],limits:{},options:null});
    assert.deepEqual([answering.state,answering.count,answering.until],['stopped',1,reset]);
    assert.deepEqual(answering.agents.map(row=>[row.id,row.state,row.until]),[['lead','stopped',reset],['ads','answering',null]]);
  } finally { await fake.close(); }
});

// #3433: the Engine keeps a model's cooldown apart from the pool's mark (credential_pool_model_cooldowns.py
// model_cooldown_until): a model cooled on every usable entry leaves each entry's `last_status` as it was. So an Agent whose
// pool marks nothing can still have its model cooled; its own model list says so, and that list is read in the same one call.
test('the Providers list reads a model the Engine cooled for an Agent whose pool marks no key out', async () => {
  const fake=await fakeHermes({managementPort:0});
  engineRecord(two,fake);
  try {
    const driver=pointedAt(fake);
    const space=spaceOf(two); const main=companyProfile(two); const ads=`ag-${'b'.repeat(32)}`;
    for(const name of [main,ads]) await provideProfile(install(fake),{name,soul:'',config:profileConfig(name)});
    await provideProfile(install(fake),{name:space,soul:'',config:{}});
    const key=(id,last_status)=>({id,label:id,auth_type:'api_key',source:'env:OPENCODE_GO_API_KEY',priority:0,access_token:`sk-test-${id}-0123456789`,last_status});
    const reset=new Date(Date.now()+2*3600e3).toISOString();
    fake.settings.envRows.push({env:'OPENCODE_GO_API_KEY',provider:'opencode-go',label:'OpenCode Go',primary:true,password:true,category:'provider'});
    fake.settings.providerModels['opencode-go']=['deepseek-v4.1-flash','glm-5'];
    for(const name of [main,ads]) fake.settings.profiles.get(name).env={OPENCODE_GO_API_KEY:'sk-test-go-0123456789'};
    fake.settings.profilePools.set(space,{'opencode-go':[key('space',null)]});
    // Neither pool marks its key; Lead's model is cooled on every entry all the same.
    fake.settings.profilePools.set(main,{'opencode-go':[key('lead',null)]});
    fake.settings.profileCooldowns.set(main,{'opencode-go':{'deepseek-v4.1-flash':reset}});
    fake.settings.profilePools.set(ads,{'opencode-go':[key('ads',null)]});
    const agentModels=[{agent:'lead',name:'Lead',profile:main},{agent:'ads',name:'Ads',profile:ads}];
    const owner=sessions(fake,{owner:true,agents:[ads],agentModels});
    const expected={keysOut:[],agentsOut:{lead:{'opencode-go/deepseek-v4.1-flash':reset},ads:{}}};
    const read=await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true}));
    assert.deepEqual({keysOut:read.keysOut,agentsOut:read.agentsOut},expected,'Lead\'s model is cooled though its pool marks nothing');
    assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),expected);
    const agents=agentModels.map(row=>({id:row.agent,name:row.name,model:'opencode-go/deepseek-v4.1-flash',fallback:{model:null},keysOut:read.agentsOut[row.agent]}));
    const answering=agentsAnswering({agents,accounts:[{provider:'opencode-go',on:true,out:false,key:true}],known:['opencode-go'],limits:{},options:null});
    assert.deepEqual([answering.state,answering.count,answering.until],['stopped',1,reset]);
    assert.deepEqual(answering.agents.map(row=>[row.id,row.state,row.until]),[['lead','stopped',reset],['ads','answering',null]]);
    // An account limit still counts only for a provider the Agent's own pool marks.
    fake.settings.profileLimits.set(ads,{'opencode-go':reset});
    assert.deepEqual((await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two}))).agentsOut.ads,{});
  } finally { await fake.close(); }
});

// #2702, #2965: a key whose usage ran out is named by its provider, from the credential pool of the Company's shared space,
// which holds the key, so Settings › Providers says it is out rather than "Key saved". Only a provider all of whose key
// entries that pool marks exhausted is named; the root's pool, which holds no key of the Company's, is never read for it.
test('the Providers list\'s sign-in read names each provider whose keys the shared space\'s pool found out of usage', async () => {
 const fake=await fakeHermes({managementPort:0});
 engineRecord(two,fake);
 try {
  const driver=pointedAt(fake);
  const space=spaceOf(two);
  await provideProfile(install(fake),{name:companyProfile(two),soul:'',config:profileConfig(companyProfile(two))});
  await provideProfile(install(fake),{name:space,soul:'',config:{}});
  const key=(id,last_status)=>({id,label:id,auth_type:'api_key',source:`env:${id}`,priority:0,access_token:`sk-test-${id}-0123456789`,last_status});
  fake.settings.profilePools.set(space,{'opencode-go':[key('go1','exhausted')],openrouter:[key('or1','exhausted'),key('or2',null)],deepseek:[key('ds1',null)]});
  // The root's pool marks another key of a provider out: it is not the Company's key, so it says nothing of it.
  fake.settings.defaultPool.deepseek=[key('root-ds','exhausted')];
  const owner=sessions(fake,{owner:true});
  const read=await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true}));
  assert.deepEqual(read.keysOut,['opencode-go'],'OpenRouter still has a key left, and DeepSeek\'s is out only in the root\'s pool');
  assert.equal('keysOut' in await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two})),false,'a read that does not ask does not read the pool');
  // The quota alone, as the Providers list reads it again while the pool was not read (#2997).
  // The Company's Agents are not read here (no company_agent_models rows): the shared space's answer stands, and the read
  // says the Agents are unread, so the browser asks again until they are (#3435 review).
  assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),{keysOut:['opencode-go'],agentsUnread:true});
  fake.settings.poolNamedFail=true;
  assert.equal((await withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true}))).keysOut,null,'an unread pool is unread, not none out');
  assert.deepEqual(await withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})),{keysOut:null});
  // #2997: the shared space's pool failing alone leaves the sign-in read whole: a good read the web process keeps, its
  // quota unread, and the quota read alone is no good read.
  fake.settings.poolNamedFail=false; fake.settings.poolFailAt.add(space);
  const whole=await measuredRead(()=>withDriver(SIGNINS,driver,()=>readCompanySignIns(owner.db,{company:two,keysOut:true})));
  assert.equal(whole.value.keysOut,null);
  assert.ok(whole.value.signIns&&whole.value.accounts,'the sign-ins and the accounts are read');
  assert.equal(whole.good,true,'the pool\'s failure is said by the quota alone');
  const alone=await measuredRead(()=>withDriver(SIGNINS,driver,()=>readCompanyKeysOut(owner.db,{company:two})));
  assert.deepEqual([alone.value,alone.good],[{keysOut:null},false]);
 } finally { await fake.close(); }
});
