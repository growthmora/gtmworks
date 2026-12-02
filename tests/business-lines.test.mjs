import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { makeSharedSpace, sharedSkillNames } from '../lib/shared-skills.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { businessLinesSkill, freeSlug, indexLimit, lineParts, lineSkill, linesOf, notWritten, partText, slugOf, slugShape } from '../lib/business-lines-skill.mjs';
import { makeBusinessLine, readBusinessLines } from '../lib/business-lines.mjs';
import { i18n } from '../lib/i18n.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { profileConfig } from '../lib/agent-toolsets.mjs';
import { readRunEvents, startSessionRun } from '../lib/engine/runs.mjs';
import { liveLines } from '../lib/live-steps.mjs';

// An Administrator makes a Business line (#1157, spec #1050): gtmworks writes the business-lines Skill whole in the
// Company's shared space and makes the line's own Skill, unlocked, over the repo's fake Engine; the database checks the
// Role and the text and logs each line made (supabase/tests/business_lines.sql).
const rs='10000000-0000-0000-0000-000000000001';
const space=`cs-${rs.replaceAll('-','')}`;
const lead=`co-${rs.replaceAll('-','')}`;
engineRecord(rs,{address:'http://127.0.0.1:9'});
const indexOf=content=>/^description: (.*)$/m.exec(content)?.[1]??'';
const unquoted=value=>value.startsWith('"')?JSON.parse(value):value;

// The Administrator's session: check_business_line answers the text trimmed, as the database does, and each log call is
// kept.
const session=(logged=[],check=args=>({data:{name:args.name.trim(),description:args.description.trim()},error:null}))=>({logged,
 rpc:async(name,args)=>name==='check_business_line'?check(args)
  :name==='company_engine_target'?{data:[{profile:lead,profiles:[lead]}],error:null}
  :name==='log_business_line'?(logged.push(args),{data:null,error:null}):{data:null,error:null}});
const withSpace=async()=>{
 const fake=await engineServing(rs);
 assert.equal((await makeSharedSpace(await companyEngine(rs),rs)).state,'provided');
 return fake;
};
const skillOf=(fake,name)=>fake.settings.skills.get(space)?.get(name);

test('a slug is made from the first name: its Latin letters and digits, or `line` when it has none', () => {
 assert.equal(slugOf('RS Learning'),'rs-learning');
 assert.equal(slugOf('  Offline & Live — Courses!! '),'offline-live-courses');
 assert.equal(slugOf('Café Ünï'),'cafe-uni');
 assert.equal(slugOf('الكورسات الأوفلاين'),'line');
 assert.equal(slugOf('None'),'line','none is Whole Company');
 const long=slugOf('A very long business line name that keeps going on and on');
 assert.ok(long.length<=40&&slugShape.test(long),long);
 for(const name of ['RS Learning','!!','x'.repeat(80),'دورات 2027']) assert.ok(slugShape.test(slugOf(name))&&`line-${slugOf(name)}`.length<=64,name);
});

test('a slug another line holds is numbered', () => {
 const lines=[{slug:'rs-learning'},{slug:'rs-learning-2'},{slug:'line'}];
 assert.equal(freeSlug('RS  learning',lines),'rs-learning-3');
 assert.equal(freeSlug('الكورسات',lines),'line-2');
 assert.equal(freeSlug('Courses',lines),'courses');
});

test('the business-lines Skill holds every line and the picking rule, and reads back as the lines it was written from', () => {
 const lines=[{slug:'rs-learning',name:'RS Learning',description:'The online platform: courses on demand.'},
  {slug:'line',name:'الكورسات الأوفلاين واللايف',description:'Workshops in Cairo --> and <live> rounds, "quoted".'}];
 const content=businessLinesSkill(lines);
 assert.deepEqual(linesOf(content),lines);
 for(const said of ['`rs-learning`: RS Learning. The online platform','tenant','ask the person one question','`line-<slug>`','weak point','whole company'])
  assert.ok(content.includes(said),said);
 assert.deepEqual(linesOf(businessLinesSkill([])),[]);
 assert.ok([...indexOf(content)].length<=indexLimit);
});

test('a line\'s own Skill names the line, and its description in the Skills index stays within the Engine\'s 60 characters', () => {
 const line={slug:'rs-learning',name:'RS Learning',description:'The online platform.'};
 const content=lineSkill(line);
 assert.match(content,/^---\nname: line-rs-learning\ndescription: "Business line: RS Learning"\n---\n# RS Learning\n\nThe online platform\.\n/);
 const long=lineSkill({slug:'x',name:'ا'.repeat(40),description:'d'});
 assert.ok([...unquoted(indexOf(long))].length<=indexLimit,unquoted(indexOf(long)));
});

test('an Administrator makes a line: the line\'s own Skill and the business-lines Skill are written in the shared space, the line Skill unlocked, and the line is logged', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  assert.deepEqual(await readBusinessLines(db,rs),{state:'found',lines:[]},'a new space holds no line');
  assert.deepEqual(await makeBusinessLine(db,{company:rs,name:'  RS Learning ',description:' The online platform. '}),{outcome:'businessLineMade',slug:'rs-learning'});
  const line={slug:'rs-learning',name:'RS Learning',description:'The online platform.'};
  assert.equal(skillOf(fake,'business-lines'),businessLinesSkill([line]));
  assert.equal(skillOf(fake,'line-rs-learning'),lineSkill(line));
  assert.ok(fake.settings.skillLocks.has(`${space}:business-lines`),'business-lines stays locked');
  assert.ok(!fake.settings.skillLocks.has(`${space}:line-rs-learning`),'the line\'s own Skill is left unlocked for Lead');
  assert.deepEqual(db.logged,[{c:rs,slug:'rs-learning',name:'RS Learning'}]);
  assert.deepEqual(await readBusinessLines(db,rs),{state:'found',lines:[line]},'the team reads it at once');
 } finally { await fake.close(); }
});

test('a name a line has is refused; a name whose slug another line holds is numbered and says so', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:rs,name:'RS Learning',description:'The platform.'});
  assert.deepEqual(await makeBusinessLine(db,{company:rs,name:'rs   LEARNING',description:'Again.'}),{outcome:'businessLineTaken'});
  assert.deepEqual(await makeBusinessLine(db,{company:rs,name:'RS-Learning!',description:'Another one.'}),{outcome:'businessLineNumbered',slug:'rs-learning-2'});
  assert.deepEqual((await readBusinessLines(db,rs)).lines?.map(line=>line.slug),['rs-learning','rs-learning-2']);
  assert.equal(db.logged.length,2,'a refused line is not logged');
 } finally { await fake.close(); }
});

test('two lines made at once do not overwrite each other', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  const made=await Promise.all([makeBusinessLine(db,{company:rs,name:'RS Learning',description:'Platform.'}),makeBusinessLine(db,{company:rs,name:'Courses',description:'Offline and live.'})]);
  assert.deepEqual(made.map(answer=>answer.outcome),['businessLineMade','businessLineMade']);
  assert.deepEqual(linesOf(skillOf(fake,'business-lines')).map(line=>line.slug),['rs-learning','courses']);
  assert.ok(skillOf(fake,'line-rs-learning')&&skillOf(fake,'line-courses'));
 } finally { await fake.close(); }
});

test('the database\'s refusal is the answer, and nothing is written', async () => {
 const fake=await withSpace();
 try {
  for(const refusal of ['businessLineNotAllowed','businessLineEmpty','businessLineTooLong','businessLineInvalid','businessLineSecret']) {
   const db=session([],()=>({data:null,error:{message:refusal}}));
   assert.deepEqual(await makeBusinessLine(db,{company:rs,name:'RS Learning',description:'Platform.'}),{outcome:refusal});
   for(const language of ['en','ar']) assert.notEqual(i18n(language).t(refusal),refusal,`${language} ${refusal}`);
  }
  assert.deepEqual(await makeBusinessLine(session(),{company:rs,name:7,description:'x'}),{outcome:'businessLineEmpty'});
  assert.equal(skillOf(fake,'business-lines'),businessLinesSkill([]));
 } finally { await fake.close(); }
});

test('a Company whose shared space is not made yet has no line, and a line cannot be made there', async () => {
 const fake=await engineServing(rs);
 try {
  assert.deepEqual(await readBusinessLines(session(),rs),{state:'none',lines:[]});
  assert.deepEqual(await makeBusinessLine(session(),{company:rs,name:'RS Learning',description:'Platform.'}),{outcome:'businessLineNoSpace'});
 } finally { await fake.close(); }
});

test('an Engine that does not answer leaves the lines unread, never empty', async () => {
 const fake=await withSpace();
 await fake.close();
 const read=await readBusinessLines(session(),rs);
 assert.equal(read.lines,null);
 assert.notEqual(read.state,'found');
});

test('a line\'s own Skill starts with a heading for every part of its detail, each not written yet, and a measure that is provisional', () => {
 const content=lineSkill({slug:'rs-learning',name:'RS Learning',description:'The online platform.'});
 const headings=[...content.matchAll(/^## (.+)$/gm)].map(([,heading])=>heading);
 assert.deepEqual(headings,['Audience','Offerings','Prices and currency','Rules','Language','Look','Monthly target','Measure']);
 assert.deepEqual(lineParts.map(part=>part.heading),headings);
 for(const heading of headings.slice(0,-1)) assert.ok(content.includes(`## ${heading}\n\n${notWritten}\n`),heading);
 assert.ok(content.endsWith(`## Measure\n\n- Odoo products: ${notWritten}\n- Ad campaigns: ${notWritten}\n- Provisional: yes\n`));
 assert.ok(content.indexOf('The online platform.')<content.indexOf('## Audience'),'the name and description stand above the first part');
 assert.ok([...unquoted(indexOf(content))].length<=indexLimit);
});

// Lead fills in a line's detail when asked (#1164): Lead's profile reads the Company's shared space, and the fake model
// asked to fill in one part of a line finds the line in business-lines and patches that part of its own Skill with the
// Engine's skill_manage, as the business-lines Skill tells it. Asked to change business-lines, it patches that one.
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const fillIn=/^Fill in the (.+?) of (.+?): (.+)$/s;
/** @param {string} input @param {(name:string)=>string|null} read */
const model=(input,read)=>{
 if(input.startsWith('Change business-lines')) return {name:'business-lines',old_string:'## The lines',new_string:'## Our lines'};
 const asked=fillIn.exec(input);
 const line=asked&&linesOf(read('business-lines')??'').find(one=>one.name===asked[2]);
 const part=asked&&lineParts.find(one=>one.heading.toLowerCase()===asked[1].toLowerCase());
 if(!line||!part) return null;
 return {name:`line-${line.slug}`,old_string:partText(part),new_string:partText(part,asked[3])};
};
const withLead=async()=>{
 const fake=await withSpace();
 assert.equal((await provideProfile(install(fake),{name:lead,soul:'',config:profileConfig(lead),shared:{folder:`/opt/data/profiles/${space}/skills`,skills:sharedSkillNames}})).state,'configured');
 fake.settings.skillAsks=model;
 return fake;
};
/** Lead's Run in a Conversation, played to its end, and skill_manage's answer in its session. */
async function asked(fake,input) {
 const session=`gtmworks-${crypto.randomUUID()}`;
 const run=/** @type {string} */(await startSessionRun({...install(fake),profile:lead,session,input,idempotencyKey:`fill-${crypto.randomUUID()}`}));
 for await(const line of liveLines(run,readRunEvents({...install(fake),profile:lead,run}),{reply:true})) void line;
 const answer=fake.settings.sessions.get(session)?.messages.filter(message=>message.role==='tool').at(-1);
 return answer?JSON.parse(String(answer.content)):null;
}

test('Lead\'s edit of a line\'s own Skill is taken, under the part it was asked to fill in; an edit of the business-lines Skill is refused', async () => {
 const fake=await withLead();
 try {
  const db=session();
  await makeBusinessLine(db,{company:rs,name:'RS Learning',description:'The online platform.'});
  await makeBusinessLine(db,{company:rs,name:'Courses',description:'Offline and live.'});
  const line={slug:'rs-learning',name:'RS Learning',description:'The online platform.'};
  const listed=await (await fetch(`${fake.managementAddress}/api/skills?profile=${lead}`,{headers:{Authorization:'Bearer test-only-key'}})).json();
  assert.deepEqual(listed.filter(row=>['business-lines','line-rs-learning'].includes(row.name)).map(row=>[row.name,row.provenance,row.locked]),
   [['business-lines','external',true],['line-rs-learning','external',false]],'Lead reads both from the shared space, the line\'s own unlocked');

  const audience='Egyptian university students and fresh graduates who want a first job in marketing.';
  const answer=await asked(fake,`Fill in the audience of RS Learning: ${audience}`);
  assert.equal(answer?.success,true,JSON.stringify(answer));
  const after=skillOf(fake,'line-rs-learning');
  assert.equal(after,lineSkill(line).replace(`## Audience\n\n${notWritten}\n`,`## Audience\n\n${audience}\n`),'written under Audience, every other part as it was');
  assert.ok(after.indexOf(audience)>after.indexOf('## Audience')&&after.indexOf(audience)<after.indexOf('## Offerings'));
  assert.equal(skillOf(fake,'line-courses'),lineSkill({slug:'courses',name:'Courses',description:'Offline and live.'}),'the other line is untouched');

  const measure='- Odoo products: RS Learning subscription\n- Ad campaigns: RS Learning Meta campaigns\n- Provisional: yes, until the platform\'s sales number is agreed';
  assert.equal((await asked(fake,`Fill in the measure of RS Learning: ${measure}`))?.success,true);
  assert.ok(skillOf(fake,'line-rs-learning').endsWith(`## Measure\n\n${measure}\n`),'the Analyst reads the measure and the word provisional');

  const lines=skillOf(fake,'business-lines');
  const refused=await asked(fake,'Change business-lines');
  assert.equal(refused?.success,false);
  assert.match(String(refused?.error),/^operations\[0\] \(patch on 'business-lines'\) failed: Refusing patch: Skill 'business-lines' is locked/);
  assert.equal(skillOf(fake,'business-lines'),lines,'business-lines stays as gtmworks wrote it');
  assert.deepEqual((await readBusinessLines(db,rs)).lines?.map(one=>one.slug),['rs-learning','courses']);
 } finally { await fake.close(); }
});
