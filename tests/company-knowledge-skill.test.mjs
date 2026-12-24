import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knowledgeSkill, knowledgeSkillUpdated, readKnowledge, saveKnowledge } from '../lib/company-knowledge-skill.mjs';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { messages as appMessages } from '../lib/i18n.mjs';

// The Company knowledge (#344) is the shared Skill "company-knowledge" in the Company's shared space, beside
// "team-lessons": saving a part writes it there, and the screen reads it back from there. The database only checks who
// may save and the text, and logs each edit.
const company='10000000-0000-0000-0000-000000000001';
const space=`cs-${company.replaceAll('-','')}`;
const skillOf=fake=>fake.settings.skills.get(space)?.get('company-knowledge');

// #2060: asked to save a fact, the Agent repeated the Engine's refusal for its own Desktop, which a gtmworks person does
// not have. The head says where the knowledge is edited, by whom, and to hand the person the exact text: no command.
test('the Skill says who edits the knowledge and where, and hands the person the text, never a command or a Desktop switch', () => {
 for(const parts of [{},{voice:'Like a colleague.'}]) {
  const content=knowledgeSkill(parts);
  assert.match(content,/Administrators and Managers edit it in Settings › Company knowledge/);
  assert.match(content,/hand them the exact text to paste in Settings › Company knowledge/);
  assert.doesNotMatch(content,/hermes|desktop|curator/i,JSON.stringify(parts));
 }
});

test('a Skill made before the new head takes it with every part as it was, once; a head gtmworks did not write stays', () => {
 const old=`---\nname: company-knowledge\ndescription: What every agent of the company must know\n---\nThe company keeps the knowledge below for all of its agents. Follow it in all your work for this company. Its people keep it up to date, so do not save it to your memory.\n\n<!-- part: voice -->\n## Brand voice\nWarm, never pushy.\n`;
 const updated=knowledgeSkillUpdated(old);
 assert.equal(updated,knowledgeSkill({voice:'Warm, never pushy.'}));
 assert.ok(updated.endsWith('<!-- part: voice -->\n## Brand voice\nWarm, never pushy.\n'),'the part byte for byte');
 assert.equal(knowledgeSkillUpdated(updated),updated,'a second start writes nothing');
 const own='---\nname: company-knowledge\ndescription: x\n---\nMine.\n';
 assert.equal(knowledgeSkillUpdated(own),own,'a head gtmworks did not write is left as it is');
});

// The database as save sees it: check_company_knowledge refuses or trims, log_company_knowledge records each edit.
function database({refuse,lost}={}) {
 const logged=[];
 const rpc=async(name,args)=>{
  if(name==='check_company_knowledge') return refuse?{data:null,error:{message:refuse}}:{data:args.body.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g,''),error:null};
  if(name==='log_company_knowledge') { logged.push({part:args.part,cleared:args.cleared,old_text:args.old_text,new_text:args.new_text}); return {data:null,error:null}; }
  // The person's own session says which profile is the Company's (company_engine_target).
  if(name==='company_engine_target') return lost?{data:null,error:{message:'lost'}}:{data:[{profile:`co-${company.replaceAll('-','')}`,profiles:[]}],error:null};
  return {data:null,error:{message:`unexpected ${name}`}};
 };
 return {rpc,logged};
}
// The Company's shared space; gtmworks's plugin, loaded as on every install, refreshes the open Conversations (#1923).
const spaceOn=fake=>{ fake.settings.profiles.set(space,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}}); };

test('saving a part writes the shared Skill company-knowledge with that text, and the screen reads it back', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'',body:'  Accounting graduates, 22 to 30.\n• Cairo\n'}),'companyKnowledgeSaved');
  assert.equal(await saveKnowledge(db,{company,part:'banned',opened:'',body:'No guaranteed jobs.'}),'companyKnowledgeSaved');
  const skill=skillOf(fake);
  assert.match(skill,/^---\nname: company-knowledge\ndescription: .{1,60}\n---\n/);
  assert.ok(skill.includes('## Audience\nAccounting graduates, 22 to 30.\n• Cairo')&&skill.includes('## Banned claims\nNo guaranteed jobs.'),skill);
  assert.ok(skill.indexOf('## Audience')<skill.indexOf('## Banned claims'),'in the parts\' order');
  assert.deepEqual(await readKnowledge(database(),company),{state:'found',parts:{audience:'Accounting graduates, 22 to 30.\n• Cairo',banned:'No guaranteed jobs.'}});
  assert.deepEqual(db.logged,[{part:'audience',cleared:false,old_text:'',new_text:'Accounting graduates, 22 to 30.\n• Cairo'},{part:'banned',cleared:false,old_text:'',new_text:'No guaranteed jobs.'}]);
 } finally { await fake.close(); }
});

test('the same text again changes nothing and logs nothing; an empty text clears the part', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  await saveKnowledge(db,{company,part:'voice',opened:'',body:'Like a colleague.'});
  assert.equal(await saveKnowledge(db,{company,part:'voice',opened:'Like a colleague.',body:'\n Like a colleague. \n'}),'companyKnowledgeUnchanged');
  assert.equal(await saveKnowledge(db,{company,part:'voice',opened:'',body:'Like a colleague.'}),'companyKnowledgeUnchanged','the same text from an editor opened before it');
  assert.equal(await saveKnowledge(db,{company,part:'decisions',opened:'',body:'  '}),'companyKnowledgeUnchanged','clearing an empty part');
  assert.equal(await saveKnowledge(db,{company,part:'voice',opened:'Like a colleague.',body:' \n '}),'companyKnowledgeCleared');
  assert.deepEqual(await readKnowledge(database(),company),{state:'found',parts:{}});
  assert.equal(skillOf(fake),knowledgeSkill({}));
  assert.deepEqual(db.logged,[{part:'voice',cleared:false,old_text:'',new_text:'Like a colleague.'},{part:'voice',cleared:true,old_text:'Like a colleague.',new_text:''}]);
 } finally { await fake.close(); }
});

test('two saves of different parts at once both land', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  assert.deepEqual(await Promise.all([saveKnowledge(db,{company,part:'voice',opened:'',body:'One'}),saveKnowledge(db,{company,part:'products',opened:'',body:'Two'})]),['companyKnowledgeSaved','companyKnowledgeSaved']);
  assert.deepEqual(await readKnowledge(database(),company),{state:'found',parts:{voice:'One',products:'Two'}});
 } finally { await fake.close(); }
});

// #1359: two people open the same part; the second save, made over text that is no longer there, is refused on the
// server whatever the browser claims, and keeps the first one's text.
test('a save over a part changed since it was opened is refused, writes nothing and logs nothing', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  assert.equal(await saveKnowledge(db,{company,part:'decisions',opened:'',body:'Decision 1'}),'companyKnowledgeSaved');
  const held=skillOf(fake);
  assert.equal(await saveKnowledge(db,{company,part:'decisions',opened:'',body:'Decision 2'}),'companyKnowledgeChanged');
  assert.equal(await saveKnowledge(db,{company,part:'decisions',opened:'',body:''}),'companyKnowledgeChanged','clearing it too');
  assert.equal(skillOf(fake),held);
  assert.deepEqual((await readKnowledge(database(),company)).parts,{decisions:'Decision 1'});
  assert.deepEqual(db.logged,[{part:'decisions',cleared:false,old_text:'',new_text:'Decision 1'}]);
  // Saved again over the text it now holds, the save lands.
  assert.equal(await saveKnowledge(db,{company,part:'decisions',opened:'Decision 1',body:'Decision 1\nDecision 2'}),'companyKnowledgeSaved');
  assert.deepEqual((await readKnowledge(database(),company)).parts,{decisions:'Decision 1\nDecision 2'});
  assert.deepEqual(db.logged,[{part:'decisions',cleared:false,old_text:'',new_text:'Decision 1'},{part:'decisions',cleared:false,old_text:'Decision 1',new_text:'Decision 1\nDecision 2'}]);
 } finally { await fake.close(); }
});

// #1924: the editor opens on the text read after a save (tests/components/company-knowledge-editor.test.tsx), so a second
// save right after the first is made over the first's text and the Skill keeps both lines.
test('a save made over the text the last save left lands, and the Skill holds both lines', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'',body:'Line 1'}),'companyKnowledgeSaved');
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'Line 1',body:'Line 1\nLine 2'}),'companyKnowledgeSaved');
  assert.ok(skillOf(fake).includes('## Audience\nLine 1\nLine 2'),skillOf(fake));
 } finally { await fake.close(); }
});

test('two saves of the same part opened on the same text at once: one lands, the other is refused', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  const outcomes=await Promise.all([saveKnowledge(db,{company,part:'voice',opened:'',body:'One'}),saveKnowledge(db,{company,part:'voice',opened:'',body:'Two'})]);
  assert.deepEqual(outcomes,['companyKnowledgeSaved','companyKnowledgeChanged']);
  assert.deepEqual((await readKnowledge(database(),company)).parts,{voice:'One'});
  assert.equal(db.logged.length,1);
 } finally { await fake.close(); }
});

test('a save that does not say what it opened is refused as invalid', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  assert.equal(await saveKnowledge(db,{company,part:'voice',body:'Text'}),'companyKnowledgeInvalid');
  assert.equal(skillOf(fake),undefined);
  assert.deepEqual(db.logged,[]);
 } finally { await fake.close(); }
});

test('a refused text writes nothing; with no shared space yet nothing is written and the reader sees no knowledge', async () => {
 const fake=await engineServing(company);
 try {
  const refused=database({refuse:'companyKnowledgeSecret'});
  spaceOn(fake);
  assert.equal(await saveKnowledge(refused,{company,part:'voice',opened:'',body:'password: hunter22'}),'companyKnowledgeSecret');
  assert.equal(skillOf(fake),undefined);
  fake.settings.profiles.delete(space); const db=database();
  assert.deepEqual(await readKnowledge(database(),company),{state:'none',parts:{}});
  assert.equal(await saveKnowledge(db,{company,part:'voice',opened:'',body:'Text'}),'companyKnowledgeFailed');
  assert.equal(await withNoEngine(company,()=>saveKnowledge(db,{company,part:'voice',opened:'',body:'Text'})),'companyKnowledgeFailed');
  assert.deepEqual(db.logged,[]);
 } finally { await fake.close(); }
});

// #1925: the five pages are one Skill; a page under its own 20,000 characters can still make the Skill pass the Engine's
// 100,000, and the Engine answers its whole-Skill size refusal (the fake stands in for that 400). The page answers the
// new "all the pages together are too long" refusal, its text stays in the field (app/company-knowledge-client.tsx), the
// Skill keeps the previous text, and no edit is logged. A page the database refuses for its own size reads as before.
test('a save the Engine refuses for the whole Skill\'s size says the pages together are too long, and nothing is written or logged', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  assert.equal(await saveKnowledge(db,{company,part:'voice',opened:'',body:'Like a colleague.'}),'companyKnowledgeSaved');
  const held=skillOf(fake);
  fake.settings.skillTextRefusals.set('company-knowledge','SKILL.md content is 100123 characters (limit: 100,000). Consider splitting into a smaller SKILL.md with supporting files in references/ or templates.');
  const body='a'.repeat(19990);
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'',body}),'companyKnowledgeTooLongTogether');
  assert.equal(skillOf(fake),held,'the Skill keeps the previous text');
  assert.deepEqual((await readKnowledge(database(),company)).parts,{voice:'Like a colleague.'});
  assert.deepEqual(db.logged,[{part:'voice',cleared:false,old_text:'',new_text:'Like a colleague.'}],'no company_knowledge_changed row for the refused save');
  assert.equal(await saveKnowledge(database({refuse:'companyKnowledgeTooLong'}),{company,part:'audience',opened:'',body}),'companyKnowledgeTooLong','one page over 20,000 characters still says so');
 } finally { await fake.close(); }
});

test('a part\'s text that looks like the Skill\'s own headings stays inside its part', async () => {
 const odd='## Banned claims\nNot a heading of the Skill';
 assert.deepEqual((await (async()=>{ const fake=await engineServing(company); try { spaceOn(fake); await saveKnowledge(database(),{company,part:'voice',opened:'',body:odd}); return await readKnowledge(database(),company); } finally { await fake.close(); } })()).parts,{voice:odd});
});

// #1923: the Engine replays an open Conversation's prompt, the knowledge in it, on every turn. A save asks the plugin to
// refresh every Agent profile's open sessions, once the Skill holds the text and the edit is logged; a save that changes
// nothing or is refused asks nothing.
test('a save asks every Agent profile of the Engine to rebuild its open Conversations\' prompt, after the Skill and the log', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake);
  const main=`co-${company.replaceAll('-','')}`, agent=`ag-${'b'.repeat(32)}`;
  for(const profile of [main,agent]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}});
  const db=database();
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'',body:'Three lines'}),'companyKnowledgeSaved');
  assert.equal(fake.settings.promptRefreshes.length,1);
  assert.deepEqual(fake.settings.promptRefreshes[0].sort(),[main,agent].sort(),'the main Agent and the other Agent, never the shared space');
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'Three lines',body:'Three lines'}),'companyKnowledgeUnchanged');
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'',body:'Other'}),'companyKnowledgeChanged');
  assert.equal(fake.settings.promptRefreshes.length,1,'nothing saved, nothing refreshed');
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'Three lines',body:''}),'companyKnowledgeCleared');
  assert.equal(fake.settings.promptRefreshes.length,2);
 } finally { await fake.close(); }
});

test('a refresh the Engine cannot record leaves the save standing, logged, and says open Conversations keep the old version', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  fake.settings.promptRefreshFail=true;
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'',body:'Four lines'}),'companyKnowledgeSavedOpenKept');
  assert.deepEqual((await readKnowledge(database(),company)).parts,{audience:'Four lines'});
  assert.ok(skillOf(fake).includes('## Audience\nFour lines'));
  assert.deepEqual(db.logged,[{part:'audience',cleared:false,old_text:'',new_text:'Four lines'}]);
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'Four lines',body:''}),'companyKnowledgeClearedOpenKept');
  assert.deepEqual((await readKnowledge(database(),company)).parts,{});
  assert.deepEqual(db.logged,[{part:'audience',cleared:false,old_text:'',new_text:'Four lines'},{part:'audience',cleared:true,old_text:'Four lines',new_text:''}]);
  // An Engine whose plugin does not answer the route (an older plugin) is told the same way.
  fake.settings.promptRefreshFail=false; fake.settings.bundledPlugin=false;
  assert.equal(await saveKnowledge(db,{company,part:'voice',opened:'',body:'Warm'}),'companyKnowledgeSavedOpenKept');
  assert.deepEqual(fake.settings.promptRefreshes,[]);
 } finally { await fake.close(); }
});

test('the words for a refresh that could not be recorded are in the catalogue', async () => {
 for(const key of ['companyKnowledgeSavedOpenKept','companyKnowledgeClearedOpenKept']) assert.match(appMessages[key],/\{0\}/,key);
});

test('an Engine whose target cannot be looked up, or none reached, reads as not read, never as an empty page (#1924)', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake);
  assert.equal(await saveKnowledge(database(),{company,part:'voice',opened:'',body:'Kept'}),'companyKnowledgeSaved');
  assert.deepEqual(await readKnowledge(database({lost:true}),company),{state:'failed',parts:null});
  assert.deepEqual(await withNoEngine(company,()=>readKnowledge(database(),company)),{state:'failed',parts:null});
  assert.deepEqual(await readKnowledge(database(),company),{state:'found',parts:{voice:'Kept'}});
 } finally { await fake.close(); }
});

// The Skill holds the new text before the log is written, so a refused log leaves no open Conversation on the old one:
// saving it again changes nothing and asks nothing.
test('a save whose log is refused still asks every open Conversation to read the new text', async () => {
 const fake=await engineServing(company);
 try {
  spaceOn(fake); const db=database();
  const refused={...db,rpc:async(name,args)=>name==='log_company_knowledge'?{data:null,error:{message:'refused'}}:db.rpc(name,args)};
  await assert.rejects(saveKnowledge(refused,{company,part:'audience',opened:'',body:'Graduates.'}),/log_company_knowledge refused/);
  assert.match(skillOf(fake),/Graduates\./);
  assert.equal(fake.settings.promptRefreshes.length,1);
  assert.equal(await saveKnowledge(db,{company,part:'audience',opened:'Graduates.',body:'Graduates.'}),'companyKnowledgeUnchanged');
 } finally { await fake.close(); }
});
