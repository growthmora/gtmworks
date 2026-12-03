// CI runs this on stdin inside /app in the installed web container, using its HTTP APIs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const {hermesEngine:engineFor}=await import(`${process.cwd()}/lib/engine/contract.mjs`);
const {registerEngine}=await import(`${process.cwd()}/lib/engine-record.mjs`);
const {provideSharedSpace,writeSharedSkill,readSharedSkill}=await import(`${process.cwd()}/lib/engine/skills.mjs`);
const {knowledgeSkill}=await import(`${process.cwd()}/lib/company-knowledge-skill.mjs`);

const seed=process.argv[2]==='seed';
const origin='http://gateway:8080';
const admin=createClient(origin,process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false}});
const credentials={email:'restore@example.com',password:'Install-restore-239!'};
const checked=async query=>{const {data,error}=await query; assert.equal(error,null,JSON.stringify(error)); return data;};
// The Agents' profiles, instructions, knowledge, skills, memory and history live only in the bundled Engine's volume
// (#349): an Agent's instruction and the Company knowledge are written through the engine contract before the backup and
// read back after the restore, so a backup that left the volume out fails here.
assert.ok(process.env.ENGINE_KEY,'the install key is in the web container');
const engine={address:process.env.HERMES_ADDRESS||'http://gtmworks-engine-first:8642',profile:'default',key:process.env.ENGINE_KEY};
// An Agent profile no Agent of the database names, so only the Engine's volume can give its instruction back after a
// restore.
const ruleProfile='ag-00000000000000000000000000000349';
const rule='Always close the install check with the line keep this rule.';
const knowledge='The install check calls its customers partners.';
const spaceOf=company=>`cs-${String(company).replaceAll('-','')}`;
const keptFile=company=>`${company}/keep.txt`;
if(seed) {
 const {user}=await checked(admin.auth.admin.createUser({...credentials,email_confirm:true}));
 await checked(admin.from('people').insert({id:user.id,name:'Restore Person'}));
 const companies=[];
 for(const slug of ['restore-one','restore-two']) {
  // Like bootstrap-owner and the test seed, supply the UUID; companies.id has no default. A Company names the Engine
  // record it is made on (#382), so the install's Engine is registered for it first.
  const company=randomUUID();
  const record=await registerEngine(admin,{address:engine.address,key:engine.key});
  const created=await checked(admin.from('companies').insert({id:company,slug,name:slug,engine_id:record.id}).select().single());
  companies.push(created.id);
  await checked(admin.from('members').insert({company_id:company,person_id:user.id,role:'contributor'}));
  // One stored file in the Company's own folder, written by the server (the external-agent API is gone, #341; the old
  // board's Cards that held files left with their tables, #1296).
  await checked(admin.storage.from('creatives').upload(keptFile(company),new Blob([`File for ${slug}`],{type:'text/plain'})));
 }
 // An Agent with a line of its instructions in its SOUL.md, and each Company's knowledge in its shared space (ADR 0016,
 // #344).
 const agent=await engineFor(engine).createAgent({name:ruleProfile,instructions:`You are the install check Agent.\n${rule}`});
 assert.ok(['created','exists'].includes(agent.state),`the Agent profile: ${agent.state}`);
 for(const company of companies) {
  // The worker makes a shared space only for a Company with a recorded profile, which these have not: the check makes it.
  const space=await provideSharedSpace(engine,{name:spaceOf(company)});
  assert.equal(space.state,'provided',`the shared space of ${company}`);
  const {state}=await writeSharedSkill(engine,{space:spaceOf(company),name:'company-knowledge',content:knowledgeSkill({voice:knowledge})});
  assert.ok(['written','unchanged'].includes(state),`the Company knowledge of ${company}: ${state}`);
 }
}
// Read back from the Engine's volume: the seed reads what it just wrote, and verify reads the volume a restore put back.
const kept=await engineFor(engine).readAgent(ruleProfile);
assert.equal(kept.state,'found','the restored volume holds the Agent profile');
assert.ok(kept.agent.instructions.includes(rule),'the restored volume holds the Agent\'s instruction');
const person=createClient(origin,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false}});
const {user}=await checked(person.auth.signInWithPassword(credentials));
assert.equal((await checked(person.from('people').select('name').eq('id',user.id).single())).name,'Restore Person');
for(const slug of ['restore-one','restore-two']) {
 const company=await checked(person.from('companies').select().eq('slug',slug).single());
 assert.equal(company.name,slug);
 const found=await readSharedSkill(engine,{space:spaceOf(company.id),name:'company-knowledge'});
 assert.equal(found.state,'found',`the Company knowledge of ${slug}: ${found.state}`);
 assert.ok(found.content.includes(knowledge),`the Company knowledge of ${slug} is in the restored volume`);
 assert.equal((await checked(person.from('members').select('role').eq('company_id',company.id).eq('person_id',user.id).single())).role,'contributor');
 const stored=await checked(person.storage.from('creatives').list(company.id));
 assert.deepEqual(stored.map(file=>file.name),['keep.txt'],`the Member reads the stored file of ${slug}`);
 const {signedUrl}=await checked(admin.storage.from('creatives').createSignedUrl(keptFile(company.id),3600));
 const response=await fetch(signedUrl); assert.equal(response.status,200);
 assert.equal(await response.text(),`File for ${slug}`);
 console.log(JSON.stringify({person:user.id,company:company.id,file:keptFile(company.id),rule:ruleProfile,knowledge:found.state}));
}
