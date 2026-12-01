import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { finishProfileShares } from '../lib/profile-shares.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';
import { lockedSkills, sharedSkillNames, sharedSpace } from '../lib/shared-skills.mjs';

// #1074 (spec #1054, vault decision 0094): a profile the previous release made but had not yet pointed at the Company's
// shared Skills folder when the update stopped it is shared once by the first start after the update: the line that reads
// the folder is added beside any the profile already reads, and its lock on the Company knowledge is placed. The update's
// cutover listed those profiles (unshared_profile_work); each one shared, or gone from the Engine, is recorded and never
// asked again, so a line an Administrator removes afterwards stays removed.
const company='10000000-0000-0000-0000-000000001074';
const main=companyProfile(company);
const agent=`ag-${'a'.repeat(28)}1074`;
const space=sharedSpace(company);
const folder=`/opt/data/profiles/${space}/skills`;
const profile=config=>({soul:'',provider:'auto',model:'',key:'test-only-key',config,credentials:{}});
async function engine() {
 const fake=await engineServing(company);
 fake.settings.profiles.set(space,profile({}));
 fake.settings.skills.set(space,new Map(lockedSkills.map(skill=>[skill.name,skill.content])));
 fake.settings.profiles.set(main,profile({terminal:{cwd:`/work/${main}`}}));
 fake.settings.profiles.set(agent,profile({skills:{external_dirs:['/opt/data/extra/skills']}}));
 return fake;
}
// The worker's database: the profiles the cutover listed (unshared_profile_work) and each one recorded shared.
function service(rows,{listed=true}={}) {
 const db={pending:new Map(rows.map(row=>[row.profile,row])),recorded:[],rpc:(name,args)=>{
  if(name==='unshared_profile_work') return {range:async(from,to)=>listed?{data:[...db.pending.values()].slice(from,to+1),error:null}:{data:null,error:{message:'unsharedProfilesNotListed',code:'55000'}}};
  if(name==='record_profile_shared') { db.recorded.push(args.engine_profile); return Promise.resolve({data:db.pending.delete(args.engine_profile),error:null}); }
  throw new Error(`unexpected ${name}`);
 }};
 return db;
}
const dirsOf=(fake,name)=>fake.settings.profiles.get(name).config.skills?.external_dirs;
// Every one of the Company's locked shared Skills, locked on the profile (#1155).
const locked=(fake,name)=>sharedSkillNames.every(skill=>fake.settings.skillLocks.has(`${name}:${skill}`));

test('each listed profile reads the shared folder beside its own, holds the Company knowledge locked, and is recorded once', async () => {
 const fake=await engine();
 try {
  const db=service([{company_id:company,profile:agent,folder},{company_id:company,profile:main,folder}]);
  assert.deepEqual(await finishProfileShares(db),{shared:2,missing:0,pending:0});
  assert.deepEqual(dirsOf(fake,main),[folder]);
  assert.deepEqual(dirsOf(fake,agent),['/opt/data/extra/skills',folder],'a folder the profile already read is kept');
  assert.deepEqual(fake.settings.profiles.get(main).config.terminal,{cwd:`/work/${main}`},'the rest of its settings stays');
  assert.ok(locked(fake,main)&&locked(fake,agent),'each holds every locked shared Skill locked');
  assert.deepEqual(db.recorded.sort(),[agent,main].sort());
  // An Administrator removes the line by hand afterwards; the next start lists nothing and writes nothing.
  fake.settings.profiles.get(main).config.skills={external_dirs:[]};
  const puts=fake.settings.managementRequests.filter(request=>request.method==='PUT').length;
  assert.deepEqual(await finishProfileShares(db),{shared:0,missing:0,pending:0});
  assert.deepEqual(dirsOf(fake,main),[]);
  assert.equal(fake.settings.managementRequests.filter(request=>request.method==='PUT').length,puts);
 } finally { await fake.close(); }
});

test('a profile that already reads the folder is not written again, and is recorded', async () => {
 const fake=await engine();
 try {
  fake.settings.profiles.get(main).config.skills={external_dirs:[folder]};
  const db=service([{company_id:company,profile:main,folder}]);
  assert.deepEqual(await finishProfileShares(db),{shared:1,missing:0,pending:0});
  assert.equal(fake.settings.managementRequests.filter(request=>request.method==='PUT'&&request.path.startsWith('/api/config')).length,0);
  assert.ok(locked(fake,main));
 } finally { await fake.close(); }
});

test('before the cutover has listed them, with no shared folder yet, an Engine away or a lock refused, the profile waits for a later try', async () => {
 const fake=await engine();
 try {
  assert.deepEqual(await finishProfileShares(service([],{listed:false})),{shared:0,missing:0,pending:1},'the list is not taken yet');
  const waiting=service([{company_id:company,profile:main,folder:null}]);
  assert.deepEqual(await finishProfileShares(waiting),{shared:0,missing:0,pending:1},'no shared folder yet');
  assert.deepEqual(waiting.recorded,[]);
  fake.settings.skillLockFail=true;
  const refused=service([{company_id:company,profile:main,folder}]);
  assert.deepEqual(await finishProfileShares(refused),{shared:0,missing:0,pending:1},'the lock refused');
  assert.deepEqual(refused.recorded,[]);
  fake.settings.skillLockFail=false;
  engineRecord(company,null);
  const away=service([{company_id:company,profile:main,folder}]);
  assert.deepEqual(await finishProfileShares(away),{shared:0,missing:0,pending:1},'no Engine answers');
  assert.deepEqual(away.recorded,[]);
 } finally { await fake.close(); }
});

test('a profile the Engine no longer holds is recorded and not asked again', async () => {
 const fake=await engine();
 try {
  fake.settings.profiles.delete(agent);
  const db=service([{company_id:company,profile:agent,folder}]);
  assert.deepEqual(await finishProfileShares(db),{shared:0,missing:1,pending:0});
  assert.deepEqual(db.recorded,[agent]);
 } finally { await fake.close(); }
});

test('more than 1,000 listed profiles are read a page at a time, so the ones behind a page that waits are reached', async () => {
 const fake=await engine();
 try {
  const waiting=Array.from({length:1000},(_,at)=>({company_id:company,profile:`ag-${String(at).padStart(32,'0')}`,folder:null}));
  const db=service([...waiting,{company_id:company,profile:main,folder}]);
  assert.deepEqual(await finishProfileShares(db),{shared:1,missing:0,pending:1000});
  assert.deepEqual(db.recorded,[main]);
 } finally { await fake.close(); }
});
