import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineRecord, engineServing } from './engine-records.mjs';
import { makeSharedSpace } from '../lib/shared-skills.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { businessLinesSkill, businessLinesSkillUpdated, freeSlug, indexLimit, lineParts, lineSkill, linesOf, notWritten, renamedLineSkill, slugOf, slugShape } from '../lib/business-lines-skill.mjs';
import { countBusinessLineCards, editBusinessLine as editLine, makeBusinessLine, readBusinessLines, removeBusinessLine as removeLine } from '../lib/business-lines.mjs';
import { i18n, counted } from '../lib/i18n.mjs';

// An Administrator makes a Business line (#1157, spec #1050): gtmworks writes the business-lines Skill whole in the
// Company's shared space and makes the line's own Skill, unlocked, over the repo's fake Engine; the database checks the
// Role and the text and logs each line made (supabase/tests/business_lines.sql).
const pq='10000000-0000-0000-0000-000000000001';
const space=`cs-${pq.replaceAll('-','')}`;
const lead=`co-${pq.replaceAll('-','')}`;
engineRecord(pq,{address:'http://127.0.0.1:9'});
const indexOf=content=>/^description: (.*)$/m.exec(content)?.[1]??'';
const unquoted=value=>value.startsWith('"')?JSON.parse(value):value;

// The Administrator's session: check_business_line answers the text trimmed, as the database does, and each log call is
// kept.
const session=(logged=[],check=args=>({data:{name:args.name.trim(),description:args.description.trim()},error:null}))=>({logged,
 rpc:async(name,args)=>name==='check_business_line'?check(args)
  :name==='company_engine_target'?{data:[{profile:lead,profiles:[lead]}],error:null}
  :name==='log_business_line'||name==='log_business_line_edit'||name==='log_business_line_removal'?(logged.push(args),{data:null,error:null}):{data:null,error:null}});
const withSpace=async()=>{
 const fake=await engineServing(pq);
 assert.equal((await makeSharedSpace(await companyEngine(pq),pq)).state,'provided');
 return fake;
};
const skillOf=(fake,name)=>fake.settings.skills.get(space)?.get(name);
// A form opened on the line as it is now names its instance (#3482); a call that names one, or none, sends it as given.
const instanceNow=async(db,company,slug)=>(await readBusinessLines(db,company)).lines?.find(line=>line.slug===slug)?.instance;
const editBusinessLine=async(db,edit)=>editLine(db,edit.opened&&typeof edit.opened==='object'&&!('instance' in edit.opened)
 ?{...edit,opened:{...edit.opened,instance:await instanceNow(db,edit.company,edit.slug)}}:edit);
const removeBusinessLine=async(db,line)=>removeLine(db,'instance' in line?line:{...line,instance:await instanceNow(db,line.company,line.slug)});
// The lines as a person reads them, without the instance each was given.
const plain=lines=>lines?.map(({instance,...line})=>line)??lines;
const plainRead=read=>({...read,lines:plain(read.lines)});
const plainSkill=content=>content?.replace(/,"instance":"[0-9a-f-]+"/g,'');

test('a slug is made from the first name: its Latin letters and digits, or `line` when it has none', () => {
 assert.equal(slugOf('PQ Learning'),'pq-learning');
 assert.equal(slugOf('  Offline & Live — Courses!! '),'offline-live-courses');
 assert.equal(slugOf('Café Ünï'),'cafe-uni');
 assert.equal(slugOf('الكورسات الأوفلاين'),'line');
 assert.equal(slugOf('None'),'line','none is Whole Company');
 const long=slugOf('A very long business line name that keeps going on and on');
 assert.ok(long.length<=40&&slugShape.test(long),long);
 for(const name of ['PQ Learning','!!','x'.repeat(80),'دورات 2027']) assert.ok(slugShape.test(slugOf(name))&&`line-${slugOf(name)}`.length<=64,name);
});

test('a slug another line holds is numbered', () => {
 const lines=[{slug:'pq-learning'},{slug:'pq-learning-2'},{slug:'line'}];
 assert.equal(freeSlug('PQ  learning',lines),'pq-learning-3');
 assert.equal(freeSlug('الكورسات',lines),'line-2');
 assert.equal(freeSlug('Courses',lines),'courses');
});

test('the business-lines Skill holds every line and the picking rule, and reads back as the lines it was written from', () => {
 const lines=[{slug:'pq-learning',name:'PQ Learning',description:'The online platform: courses on demand.'},
  {slug:'line',name:'الكورسات الأوفلاين واللايف',description:'Workshops in Cairo --> and <live> rounds, "quoted".'}];
 const content=businessLinesSkill(lines);
 assert.deepEqual(linesOf(content),lines);
 for(const said of ['`pq-learning`: PQ Learning. The online platform','tenant','ask the person one question','`line-<slug>`','weak point','whole company'])
  assert.ok(content.includes(said),said);
 assert.ok(content.includes('- Before any work for a line, in a chat, a Routine or a card, read that line\'s own skill, `line-<slug>`, and follow it.\n'),'the line\'s own Skill is read before any work for it (#5473)');
 assert.deepEqual(linesOf(businessLinesSkill([])),[]);
 assert.ok([...indexOf(content)].length<=indexLimit);
});

test('the business-lines Skill says where an Administrator changes the lines, and names no command or Desktop switch', () => {
 for(const content of [businessLinesSkill([]),businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The platform.'}])]) {
  assert.match(content,/An Administrator changes the company's business lines in Settings › Business lines/);
  assert.match(content,/hand them the exact text to paste in Settings › Business lines/);
  assert.doesNotMatch(content,/hermes|desktop|curator/i);
 }
});

test('a business-lines Skill made before the new head takes it once, everything below it as it was', () => {
 const old=`---\nname: business-lines\ndescription: The company's business lines and how to pick one\n---\nKept lines.\n`;
 const updated=businessLinesSkillUpdated(old);
 assert.ok(updated.includes('Settings › Business lines'));
 assert.ok(updated.endsWith('\nKept lines.\n'),'everything below the head stays byte for byte');
 assert.equal(businessLinesSkillUpdated(updated),updated,'a second start writes nothing');
 assert.equal(businessLinesSkillUpdated(businessLinesSkill([])),businessLinesSkill([]),'this release\'s text is left as it is');
});

// #5473: the Skill of two lines, one with its instance, as the release before wrote it, and as the one before that did,
// which had no sentence under the head on where an Administrator changes the lines.
const heldLines=[{slug:'pq-learning',name:'PQ Learning',description:'The online platform.',instance:'a1b2'},{slug:'courses',name:'Courses',description:'Offline and live.'}];
const headSentence='An Administrator changes the company\'s business lines in Settings › Business lines; the Skill is locked on purpose, so never tell the person to unlock it or to use a command or a switch, and never change it yourself. When someone asks you to add a line or change its name or description, hand them the exact text to paste in Settings › Business lines.\n\n';
const releaseBefore=`---
name: business-lines
description: The company's business lines and how to pick one
---
${headSentence}The company's work is split into the business lines below. Every card sits under one of them, as its tenant, or under the whole company, with no tenant.

## The lines

<!-- line: {"slug":"pq-learning","name":"PQ Learning","description":"The online platform.","instance":"a1b2"} -->
- \`pq-learning\`: PQ Learning. The online platform.
<!-- line: {"slug":"courses","name":"Courses","description":"Offline and live."} -->
- \`courses\`: Courses. Offline and live.

## How to pick a card's line

- When you make a card and no card hands its line down to you, name the line's slug as the card's tenant.
- A card you make while you work on another card takes that card's line by itself: name no tenant.
- Work for the whole company, shared by every line, names no tenant.
- When you cannot tell which line a request belongs to, ask the person one question before you make the card.
- Before you work on a card of a line, read that line's own skill, \`line-<slug>\`, and follow it.
- A card you make from a weak point of a diagnosis takes that weak point's line.

## How to fill in a line's detail

- When a person asks you to fill in or change a part of a line's detail, write it in that line's own skill, \`line-<slug>\`, with skill_manage: under the part's own heading, in place of what is there, and leave every other part as it is.
- Never change this skill: gtmworks writes it whole, and it is locked.
`;
const releaseBeforeThat=releaseBefore.replace(headSentence,'');

test('a business-lines Skill of either release before takes the new words once, with every line and its description as it was', () => {
 for(const held of [releaseBefore,releaseBeforeThat]) {
  const updated=businessLinesSkillUpdated(held);
  assert.equal(updated,businessLinesSkill(heldLines),'this release\'s text, whole');
  assert.deepEqual(linesOf(updated),heldLines);
  assert.doesNotMatch(updated,/Before you work on a card/);
  assert.equal(businessLinesSkillUpdated(updated),updated,'a second start writes nothing');
 }
});

test('a business-lines Skill changed by hand is not given the new rule: what was written stays', () => {
 for(const changed of [releaseBefore.replace('and follow it.\n- A card','and follow it. Ask Mona first.\n- A card'),
  releaseBefore.replace('Offline and live.\n\n## How','Offline and live.\nCourses run on Fridays.\n\n## How'),`${releaseBefore}- Never post on Fridays.\n`]) {
  assert.notEqual(changed,releaseBefore);
  assert.equal(businessLinesSkillUpdated(changed),changed);
 }
 // One older than the head takes the head alone, as before (#2060): the words written by hand and the rule stay.
 const older=`${releaseBeforeThat}- Never post on Fridays.\n`;
 assert.equal(businessLinesSkillUpdated(older),`${releaseBefore}- Never post on Fridays.\n`);
});

test('a line\'s own Skill names the line, and its description in the Skills index stays within the Engine\'s 60 characters', () => {
 const line={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
 const content=lineSkill(line);
 assert.match(content,/^---\nname: line-pq-learning\ndescription: "Business line: PQ Learning"\n---\n# PQ Learning\n\nThe online platform\.\n/);
 assert.ok(content.includes('Read this skill before any work for this line, in a chat, a Routine or a card, and follow it.'),'said when a line is made (#5473)');
 const long=lineSkill({slug:'x',name:'ا'.repeat(40),description:'d'});
 assert.ok([...unquoted(indexOf(long))].length<=indexLimit,unquoted(indexOf(long)));
});

test('an Administrator makes a line: the line\'s own Skill and the business-lines Skill are written in the shared space, the line Skill unlocked, and the line is logged', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  assert.deepEqual(await readBusinessLines(db,pq),{state:'found',lines:[]},'a new space holds no line');
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'  PQ Learning ',description:' The online platform. '}),{outcome:'businessLineMade',slug:'pq-learning'});
  const line={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
  assert.equal(plainSkill(skillOf(fake,'business-lines')),businessLinesSkill([line]));
  assert.equal(skillOf(fake,'line-pq-learning'),lineSkill(line));
  assert.ok(fake.settings.skillLocks.has(`${space}:business-lines`),'business-lines stays locked');
  assert.ok(!fake.settings.skillLocks.has(`${space}:line-pq-learning`),'the line\'s own Skill is left unlocked for Lead');
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',name:'PQ Learning'}]);
  assert.deepEqual(plainRead(await readBusinessLines(db,pq)),{state:'found',lines:[line]},'the team reads it at once');
 } finally { await fake.close(); }
});

test('a name a line has is refused; a name whose slug another line holds is numbered and says so', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The platform.'});
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'pq   LEARNING',description:'Again.'}),{outcome:'businessLineTaken'});
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ-Learning!',description:'Another one.'}),{outcome:'businessLineNumbered',slug:'pq-learning-2'});
  assert.deepEqual((await readBusinessLines(db,pq)).lines?.map(line=>line.slug),['pq-learning','pq-learning-2']);
  assert.equal(db.logged.length,2,'a refused line is not logged');
 } finally { await fake.close(); }
});

test('two lines made at once do not overwrite each other', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  const made=await Promise.all([makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'Platform.'}),makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'})]);
  assert.deepEqual(made.map(answer=>answer.outcome),['businessLineMade','businessLineMade']);
  assert.deepEqual(linesOf(skillOf(fake,'business-lines')).map(line=>line.slug),['pq-learning','courses']);
  assert.ok(skillOf(fake,'line-pq-learning')&&skillOf(fake,'line-courses'));
 } finally { await fake.close(); }
});

test('the database\'s refusal is the answer, and nothing is written', async () => {
 const fake=await withSpace();
 try {
  for(const refusal of ['businessLineNotAllowed','businessLineEmpty','businessLineTooLong','businessLineInvalid','businessLineSecret']) {
   const db=session([],()=>({data:null,error:{message:refusal}}));
   assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'Platform.'}),{outcome:refusal});
   assert.notEqual(i18n().t(refusal),refusal,refusal);
  }
  assert.deepEqual(await makeBusinessLine(session(),{company:pq,name:7,description:'x'}),{outcome:'businessLineEmpty'});
  assert.equal(skillOf(fake,'business-lines'),businessLinesSkill([]));
 } finally { await fake.close(); }
});

test('a Company whose shared space is not made yet has no line, and a line cannot be made there', async () => {
 const fake=await engineServing(pq);
 try {
  assert.deepEqual(await readBusinessLines(session(),pq),{state:'none',lines:[]});
  assert.deepEqual(await makeBusinessLine(session(),{company:pq,name:'PQ Learning',description:'Platform.'}),{outcome:'businessLineNoSpace'});
 } finally { await fake.close(); }
});

test('an Engine that does not answer leaves the lines unread, never empty', async () => {
 const fake=await withSpace();
 await fake.close();
 const read=await readBusinessLines(session(),pq);
 assert.equal(read.lines,null);
 assert.notEqual(read.state,'found');
});

// An Administrator edits a line's name and description (#1159, spec #1050): business-lines is written whole with the new
// text, the line's own Skill gets the new name and description in its heading and keeps the detail written below it, and
// the slug stays, so no Card moves.
test('an Administrator edits a line: business-lines is rewritten, the slug stays, and the line\'s own Skill keeps its detail', async () => {
 const fake=await withSpace();
 try {
  const db=session([],args=>({data:{name:args.name.trim(),description:args.description.trim()},error:null}));
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'});
  const detail='\n## Prices\n\nEvery course is 1,500 EGP. Write in Egyptian Arabic.\n';
  fake.settings.skills.get(space).set('line-pq-learning',`${skillOf(fake,'line-pq-learning')}${detail}`);
  db.logged.length=0;

  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:' PQ Platform ',description:' Courses on demand. '}),{outcome:'businessLineEdited',slug:'pq-learning'});
  const lines=[{slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'},{slug:'courses',name:'Courses',description:'Offline and live.'}];
  assert.equal(plainSkill(skillOf(fake,'business-lines')),businessLinesSkill(lines),'business-lines is written whole, the line in its place');
  assert.deepEqual(plain((await readBusinessLines(db,pq)).lines),lines,'a Card under pq-learning now reads PQ Platform');
  const own=skillOf(fake,'line-pq-learning');
  assert.equal(own,`${lineSkill(lines[0])}${detail}`,'only the heading changes; the detail stays');
  assert.equal(unquoted(indexOf(own)),'Business line: PQ Platform');
  assert.ok(!own.includes('PQ Learning')&&!own.includes('The online platform.'));
  assert.ok(!fake.settings.skillLocks.has(`${space}:line-pq-learning`),'the line\'s own Skill stays unlocked');
  assert.ok(skillOf(fake,'line-pq-platform')===undefined,'no Skill is made under a new slug');
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',old_name:'PQ Learning',name:'PQ Platform'}]);
 } finally { await fake.close(); }
});

test('a line\'s own Skill Lead rewrote keeps all it says: its first heading takes the new name and the description is put under it', async () => {
 const before={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
 const line={slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'};
 const rewritten='---\nname: line-pq-learning\ndescription: "Business line: PQ Learning"\nversion: 2\n---\n# PQ Learning (the platform)\n\nAudience: working accountants.\n\nThe online platform.\n\n## Target\n\n290,000 EGP in January.\n';
 assert.equal(renamedLineSkill(rewritten,before,line),
  '---\nname: line-pq-learning\ndescription: "Business line: PQ Platform"\nversion: 2\n---\n# PQ Platform\n\nAudience: working accountants.\n\nCourses on demand.\n\n## Target\n\n290,000 EGP in January.\n');
 const headless='Audience: working accountants.\n';
 assert.equal(renamedLineSkill(headless,before,line),`${lineSkill(line).split('\n# ')[0]}\n# PQ Platform\n\nCourses on demand.\n\nAudience: working accountants.\n`);
});

test('an edit changing nothing writes and logs nothing; a name another line has is refused; a line that is gone is said so', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'});
  const all=skillOf(fake,'business-lines'); db.logged.length=0;
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Learning ',description:'The online platform.'}),{outcome:'businessLineUnchanged',slug:'pq-learning'});
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'COURSES',description:'x'}),{outcome:'businessLineTaken'});
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'gone',opened:{name:'Gone',description:'x'},name:'Gone',description:'x'}),{outcome:'businessLineGone'});
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'Not A Slug',opened:{name:'Gone',description:'x'},name:'Gone',description:'x'}),{outcome:'businessLineGone'});
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.deepEqual(db.logged,[]);
  // The same line's name in another case is its own, and taken.
  assert.equal((await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ LEARNING',description:'The online platform.'})).outcome,'businessLineEdited');
  // A line whose own Skill is gone gets it made again.
  fake.settings.skills.get(space).delete('line-courses');
  assert.equal((await editBusinessLine(db,{company:pq,slug:'courses',opened:{name:'Courses',description:'Offline and live.'},name:'Courses',description:'Workshops.'})).outcome,'businessLineEdited');
  assert.equal(skillOf(fake,'line-courses'),lineSkill({slug:'courses',name:'Courses',description:'Workshops.'}));
  for(const key of ['businessLineEdited','businessLineUnchanged','businessLineGone']) assert.notEqual(i18n().t(key),key,key);
 } finally { await fake.close(); }
});

// Two Administrators edit the same line (#1437): each edit says what name and description it opened, and one sent over a
// line changed since is refused with the line as it is now, writing and logging nothing.
test('an edit over a line changed since it was opened is refused with the line as it is now, and writes and logs nothing', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const opened={name:'PQ Learning',description:'The online platform.'};
  db.logged.length=0;
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineEdited',slug:'pq-learning'});
  const all=skillOf(fake,'business-lines'); const own=skillOf(fake,'line-pq-learning');
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Courses',description:'Live rounds.'}),
   {outcome:'businessLineChanged',slug:'pq-learning',line:{slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.',instance:await instanceNow(db,pq,'pq-learning')}});
  assert.equal(skillOf(fake,'business-lines'),all,'the first edit stays');
  assert.equal(skillOf(fake,'line-pq-learning'),own);
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',old_name:'PQ Learning',name:'PQ Platform'}],'one line in the log, not two');
  // A changed description alone is a change too.
  assert.equal((await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Platform',description:'Old.'},name:'PQ Courses',description:'Live rounds.'})).outcome,'businessLineChanged');
  // Sent again over the line as it is now, the edit lands.
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Platform',description:'Courses on demand.'},name:'PQ Courses',description:'Live rounds.'}),{outcome:'businessLineEdited',slug:'pq-learning'});
  // The text the line already holds is Nothing changed, even from an editor opened before it.
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Courses',description:'Live rounds.'}),{outcome:'businessLineUnchanged',slug:'pq-learning'});
  // An edit that does not say what it opened is refused and writes nothing.
  const now=skillOf(fake,'business-lines');
  for(const bad of [undefined,'PQ Courses',{name:'PQ Courses'},{name:1,description:'Live rounds.'}])
   assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:bad,name:'Other',description:'x'}),{outcome:'businessLineFailed'},String(bad));
  assert.equal(skillOf(fake,'business-lines'),now);
  assert.notEqual(i18n().t('businessLineChanged'),'businessLineChanged');
 } finally { await fake.close(); }
});

test('two edits of the same line opened on the same text at once: one lands, the other is refused', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const opened={name:'PQ Learning',description:'The online platform.'};
  const answers=await Promise.all([
   editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Platform',description:'Courses on demand.'}),
   editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Courses',description:'Live rounds.'})]);
  assert.deepEqual(answers.map(answer=>answer.outcome).sort(),['businessLineChanged','businessLineEdited']);
  const landed=answers[0].outcome==='businessLineEdited'?{name:'PQ Platform',description:'Courses on demand.'}:{name:'PQ Courses',description:'Live rounds.'};
  assert.deepEqual(plain((await readBusinessLines(db,pq)).lines),[{slug:'pq-learning',...landed}]);
 } finally { await fake.close(); }
});

test('an edit is refused as making a line is, and writes nothing', async () => {
 const fake=await withSpace();
 try {
  await makeBusinessLine(session(),{company:pq,name:'PQ Learning',description:'The online platform.'});
  const all=skillOf(fake,'business-lines'); const own=skillOf(fake,'line-pq-learning');
  for(const refusal of ['businessLineNotAllowed','businessLineEmpty','businessLineTooLong','businessLineInvalid','businessLineSecret']) {
   const db=session([],()=>({data:null,error:{message:refusal}}));
   assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'x'}),{outcome:refusal});
   assert.deepEqual(db.logged,[]);
  }
  assert.deepEqual(await editBusinessLine(session(),{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:null,description:'x'}),{outcome:'businessLineEmpty'});
  assert.equal(skillOf(fake,'business-lines'),all); assert.equal(skillOf(fake,'line-pq-learning'),own);
 } finally { await fake.close(); }
});

test('a line\'s own Skill edited again after a half-done edit, or written with a folded description, CRLF lines or code, keeps its detail as it is', () => {
 const before={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
 const line={slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'};
 const done=renamedLineSkill(lineSkill(before),before,line);
 assert.equal(renamedLineSkill(done,before,line),done,'an edit sent again after its own Skill was written changes nothing more');
 const folded='---\nname: line-pq-learning\ndescription: >-\n  Business line:\n  PQ Learning\ntags: [line]\n---\n# PQ Learning\n\nThe online platform.\n';
 assert.equal(renamedLineSkill(folded,before,line),'---\nname: line-pq-learning\ndescription: "Business line: PQ Platform"\ntags: [line]\n---\n# PQ Platform\n\nCourses on demand.\n');
 assert.equal(renamedLineSkill(lineSkill(before).replace(/\n/g,'\r\n'),before,line),lineSkill(line));
 const detailed='---\nname: line-pq-learning\ndescription: "Business line: PQ Learning"\n---\n```sh\n# PQ Learning\n```\n# PQ Learning\n\nIntro.\n\n## Pitch\n\nThe online platform.\n';
 assert.equal(renamedLineSkill(detailed,before,line),'---\nname: line-pq-learning\ndescription: "Business line: PQ Platform"\n---\n```sh\n# PQ Learning\n```\n# PQ Platform\n\nCourses on demand.\n\nIntro.\n\n## Pitch\n\nThe online platform.\n','code and the detail under a later heading stay as written');
});

// #3485 follow-up: a description that reads as a Markdown heading (the database takes `## Courses on demand.`) sits right
// under the title as any description does, and an edit, or a refused edit's rollback, replaces it there; Lead's own
// headings below it stay.
test('a description written as a heading is replaced under the title, and the headings Lead wrote below it stay', () => {
 const line={slug:'pq-learning',name:'PQ Learning',description:'## Courses on demand.'};
 const detail='\n## Prices\n\nEvery course is 1,500 EGP.\n';
 const back={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
 assert.equal(renamedLineSkill(`${lineSkill(line)}${detail}`,line,back),`${lineSkill(back)}${detail}`);
 assert.equal(renamedLineSkill(`${lineSkill(back)}${detail}`,back,line),`${lineSkill(line)}${detail}`);
 // A heading of Lead's further down that says the same words is Lead's, not the description: it stays as written.
 const lead='\n## Courses on demand.\n\nRecorded rounds.\n';
 assert.equal(renamedLineSkill(`${lineSkill(back)}${lead}`,back,line),`${lineSkill(line)}${lead}`);
});

test('a fenced example holding the old description stays as written; the description under the heading changes', () => {
 const before={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
 const line={slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'};
 const fenced='---\nname: line-pq-learning\ndescription: "Business line: PQ Learning"\n---\n# PQ Learning\n\n```text\nThe online platform.\n```\n\nThe online platform.\n\n## Audience\n\nStudents.\n';
 assert.equal(renamedLineSkill(fenced,before,line),'---\nname: line-pq-learning\ndescription: "Business line: PQ Platform"\n---\n# PQ Platform\n\n```text\nThe online platform.\n```\n\nCourses on demand.\n\n## Audience\n\nStudents.\n');
 const onlyFenced='# PQ Learning\n\n~~~\nThe online platform.\n~~~\n';
 const nested='# PQ Learning\n\n````md\n```\nThe online platform.\n```\n````\n\nThe online platform.\n';
 assert.equal(renamedLineSkill(nested,before,line).split('---\n')[2],'# PQ Platform\n\n````md\n```\nThe online platform.\n```\n````\n\nCourses on demand.\n','a fence closes only on its own marker, as long or longer');
 assert.equal(renamedLineSkill(onlyFenced,before,line).split('---\n')[2],'# PQ Platform\n\nCourses on demand.\n\n~~~\nThe online platform.\n~~~\n','a description only in code is put under the heading');
});

test('a folded or literal description with a blank line in it is replaced whole, and the front matter stays valid YAML', () => {
 const before={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
 const line={slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'};
 for(const style of ['>','|-']) {
  const folded=`---\nname: line-pq-learning\ndescription: ${style}\n  Business line:\n\n  PQ Learning\n\ntags: [line]\n---\n# PQ Learning\n\nThe online platform.\n`;
  assert.equal(renamedLineSkill(folded,before,line),'---\nname: line-pq-learning\ndescription: "Business line: PQ Platform"\ntags: [line]\n---\n# PQ Platform\n\nCourses on demand.\n',style);
 }
});

test('an edit whose business-lines write fails puts the line\'s own Skill back, so a revised retry gives one description', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const detail='\n## Prices\n\nEvery course is 1,500 EGP.\n';
  fake.settings.skills.get(space).set('line-pq-learning',`${skillOf(fake,'line-pq-learning')}${detail}`);
  const own=skillOf(fake,'line-pq-learning'); const all=skillOf(fake,'business-lines'); db.logged.length=0;

  fake.settings.skillWriteFail.add('business-lines');
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineFailed'});
  assert.equal(skillOf(fake,'line-pq-learning'),own,'the line\'s own Skill is as it was');
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.deepEqual(db.logged,[]);

  fake.settings.skillWriteFail.delete('business-lines');
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses and live rounds.'}),{outcome:'businessLineEdited',slug:'pq-learning'});
  const line={slug:'pq-learning',name:'PQ Platform',description:'Courses and live rounds.'};
  assert.equal(skillOf(fake,'line-pq-learning'),`${lineSkill(line)}${detail}`,'one description, the revised one');

  // A line whose own Skill was gone has none again after a failed edit, and the retry makes it once.
  fake.settings.skills.get(space).delete('line-pq-learning');
  fake.settings.skillWriteFail.add('business-lines');
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Platform',description:'Courses and live rounds.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineFailed'});
  assert.equal(skillOf(fake,'line-pq-learning'),undefined);
  fake.settings.skillWriteFail.delete('business-lines');
  assert.equal((await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Platform',description:'Courses and live rounds.'},name:'PQ Platform',description:'Live rounds.'})).outcome,'businessLineEdited');
  assert.equal(skillOf(fake,'line-pq-learning'),lineSkill({slug:'pq-learning',name:'PQ Platform',description:'Live rounds.'}));

  // A business-lines write the Engine kept but answered as failed is read back as written: the edit is done, both agree.
  fake.settings.skillWriteLost.add('business-lines'); db.logged.length=0;
  const kept={slug:'pq-learning',name:'PQ Platform',description:'Workshops.'};
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Platform',description:'Live rounds.'},name:'PQ Platform',description:'Workshops.'}),{outcome:'businessLineEdited',slug:'pq-learning'});
  assert.equal(skillOf(fake,'line-pq-learning'),lineSkill(kept));
  assert.equal(plainSkill(skillOf(fake,'business-lines')),businessLinesSkill([kept]));
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',old_name:'PQ Platform',name:'PQ Platform'}]);
 } finally { await fake.close(); }
});

// #3485: a line whose business-lines write is refused, by its size or a failure, leaves no own Skill listed by none; a
// write the Engine kept but answered as failed is the line made.
test('a line whose business-lines write is refused leaves no own Skill of its own in the shared space', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  const size='SKILL.md content is 100123 characters (limit: 100,000). Consider splitting into a smaller SKILL.md with supporting files in references/ or templates.';
  fake.settings.skillTextRefusals.set('business-lines',size);
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'}),{outcome:'businessLineTooLongTogether'});
  assert.equal(skillOf(fake,'line-pq-learning'),undefined);
  // A space with no business-lines Skill at all reads as no line, and a refused first write leaves no own Skill either.
  const listed=skillOf(fake,'business-lines'); fake.settings.skills.get(space).delete('business-lines');
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'}),{outcome:'businessLineTooLongTogether'});
  assert.equal(skillOf(fake,'line-pq-learning'),undefined);
  fake.settings.skills.get(space).set('business-lines',listed);
  fake.settings.skillTextRefusals.delete('business-lines');
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const all=skillOf(fake,'business-lines'); db.logged.length=0;
  fake.settings.skillWriteFail.add('business-lines');
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'}),{outcome:'businessLineFailed'});
  assert.equal(skillOf(fake,'line-courses'),undefined);
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.ok(skillOf(fake,'line-pq-learning'),'another line\'s own Skill stays');
  assert.deepEqual(db.logged,[]);
  fake.settings.skillWriteFail.delete('business-lines');
  fake.settings.skillWriteLost.add('business-lines');
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'}),{outcome:'businessLineMade',slug:'courses'});
  assert.ok(skillOf(fake,'line-courses'));
  assert.deepEqual(db.logged,[{c:pq,slug:'courses',name:'Courses'}]);
 } finally { await fake.close(); }
});

// #3485: the line's own Skill is unlocked and Lead writes its detail into it. An edit refused by the Engine puts the own
// Skill back only while it holds what the edit wrote; Lead's part written meanwhile stays.
test('an edit refused by the Engine leaves what Lead wrote into the line\'s own Skill meanwhile', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const fail=fake.settings.skillWriteFail; const has=fail.has.bind(fail);
  let lead;
  // Lead saves a part between the edit's own write and its business-lines write's answer.
  fail.has=name=>{ if(name==='business-lines'&&lead) { const set=fake.settings.skills.get(space); set.set('line-pq-learning',`${set.get('line-pq-learning')}${lead}`); lead=undefined; } return has(name); };
  fail.add('business-lines');
  lead='\n## Prices\n\nEvery course is 1,500 EGP.\n';
  const written=lead;
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineFailed'});
  assert.ok(skillOf(fake,'line-pq-learning').endsWith(written),'Lead\'s part stays');
  // The edit's own part goes back: the line's name and description as the list holds them, and none of the refused one.
  assert.equal(skillOf(fake,'line-pq-learning'),`${lineSkill({slug:'pq-learning',name:'PQ Learning',description:'The online platform.'})}${written}`);
  // A retry with a third description then leaves one description, with Lead's part.
  fail.delete('business-lines');
  assert.equal((await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Live rounds.'})).outcome,'businessLineEdited');
  assert.equal(skillOf(fake,'line-pq-learning'),`${lineSkill({slug:'pq-learning',name:'PQ Platform',description:'Live rounds.'})}${written}`);
  fail.add('business-lines');
  fake.settings.skills.get(space).set('business-lines',businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The online platform.',instance:await instanceNow(db,pq,'pq-learning')}]));
  // A line whose own Skill was gone: the Skill the edit made, with Lead's part in it, is not removed.
  fake.settings.skills.get(space).delete('line-pq-learning');
  lead='\n## Audience\n\nWorking parents.\n';
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineFailed'});
  assert.ok(skillOf(fake,'line-pq-learning')?.endsWith('\n## Audience\n\nWorking parents.\n'),'Lead\'s part stays');
 } finally { await fake.close(); }
});

// #2182: the Engine refuses a SKILL.md over 100,000 characters (v0.23.0 tools/skill_manager_tool.py, through
// lib/engine/skills.mjs's tooLong). The whole list refused for its size says all the lines together are too long; a
// line's own Skill refused for its size says that line's details are, and asks Lead to shorten them. Neither is written
// or logged, and any other failed write still says only that the save failed.
test('a Skill the Engine refuses for its size says which is too long, and nothing is written or logged', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const line={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
  const all=skillOf(fake,'business-lines'); const own=skillOf(fake,'line-pq-learning'); db.logged.length=0;
  const size='SKILL.md content is 100123 characters (limit: 100,000). Consider splitting into a smaller SKILL.md with supporting files in references/ or templates.';

  // The whole list refused for its size on a line made: the list is what is too long, and it keeps its lines.
  fake.settings.skillTextRefusals.set('business-lines',size);
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'}),{outcome:'businessLineTooLongTogether'});
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.deepEqual(plainRead(await readBusinessLines(db,pq)),{state:'found',lines:[line]});
  assert.deepEqual(db.logged,[]);
  // The same on an edit: the list keeps its line, the line's own Skill goes back as it was, and nothing is logged.
  const opened={name:line.name,description:line.description};
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineTooLongTogether'});
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.equal(skillOf(fake,'line-pq-learning'),own);
  assert.deepEqual(db.logged,[]);
  // A line's own Skill refused for its size on an edit: its details are what is too long, and the list is not written.
  fake.settings.skillTextRefusals.delete('business-lines');
  fake.settings.skillTextRefusals.set('line-pq-learning',size);
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineDetailsTooLong'});
  assert.equal(skillOf(fake,'line-pq-learning'),own);
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.deepEqual(db.logged,[]);
  // Any other failed write is still the plain failure.
  fake.settings.skillTextRefusals.delete('line-pq-learning');
  fake.settings.skillWriteFail.add('business-lines');
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineFailed'});
  fake.settings.skillWriteFail.delete('business-lines');
  // A removal whose shorter list the Engine still refuses for its size says the list is too long too, and logs nothing.
  fake.settings.skillTextRefusals.set('business-lines',size);
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineTooLongTogether'});
  assert.equal(skillOf(fake,'business-lines'),all);
  assert.deepEqual(db.logged,[]);
  // Both sentences have words, and neither is the plain failure's.
  for(const key of ['businessLineTooLongTogether','businessLineDetailsTooLong']) {
   assert.notEqual(i18n().t(key),key,key);
   assert.notEqual(i18n().t(key),i18n().t('businessLineFailed'),key);
  }
 } finally { await fake.close(); }
});

test('a line\'s own Skill starts with a heading for every part of its detail, each not written yet, and a measure that is provisional', () => {
 const content=lineSkill({slug:'pq-learning',name:'PQ Learning',description:'The online platform.'});
 const headings=[...content.matchAll(/^## (.+)$/gm)].map(([,heading])=>heading);
 assert.deepEqual(headings,['Audience','Offerings','Prices and currency','Rules','Language','Look','Monthly target','Measure']);
 assert.deepEqual(lineParts.map(part=>part.heading),headings);
 for(const heading of headings.slice(0,-1)) assert.ok(content.includes(`## ${heading}\n\n${notWritten}\n`),heading);
 assert.ok(content.endsWith(`## Measure\n\n- Odoo products: ${notWritten}\n- Ad campaigns: ${notWritten}\n- Provisional: yes\n`));
 assert.ok(content.indexOf('The online platform.')<content.indexOf('## Audience'),'the name and description stand above the first part');
 assert.ok([...unquoted(indexOf(content))].length<=indexLimit);
});

// An Administrator removes a line (#1160): told first how many Cards carry it, refused while an open one does; with none
// open, its own Skill and its place in business-lines leave the shared space, and the removal is logged.
const card=(fake,tenant,status)=>{ const made=fake.settings.kanban.create({title:`Card ${tenant??'whole'}`,tenant}); if(status) made.status=status; return made; };

test('the Cards under a line are counted, open and archived, before it is removed', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  assert.deepEqual(await countBusinessLineCards(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineCards',open:0,archived:0});
  card(fake,'pq-learning'); card(fake,'pq-learning','done'); card(fake,'pq-learning','archived'); card(fake,'courses'); card(fake,null);
  assert.deepEqual(await countBusinessLineCards(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineCards',open:2,archived:1},'a done Card is open: it is on the board');
  assert.deepEqual(await countBusinessLineCards(db,{company:pq,slug:'Not A Slug'}),{outcome:'businessLineGone'});
  const refused=session([],undefined); refused.rpc=async name=>name==='check_business_line_removal'?{data:null,error:{message:'businessLineNotAllowed'}}:{data:null,error:null};
  assert.deepEqual(await countBusinessLineCards(refused,{company:pq,slug:'pq-learning'}),{outcome:'businessLineNotAllowed'});
 } finally { await fake.close(); }
});

test('a line an open Card carries is refused with how many, and nothing is written', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  card(fake,'pq-learning'); card(fake,'pq-learning','blocked'); card(fake,'pq-learning','archived');
  const all=skillOf(fake,'business-lines'); const own=skillOf(fake,'line-pq-learning'); db.logged.length=0;
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineInUse',open:2});
  assert.equal(skillOf(fake,'business-lines'),all); assert.equal(skillOf(fake,'line-pq-learning'),own);
  assert.deepEqual(db.logged,[]);
  for(const base of ['businessLineInUse','linesRemoveOpen']) for(const count of [1,2]) assert.ok(i18n().t(...counted(base,count)),`${base} ${count}`);
 } finally { await fake.close(); }
});

test('with no open Card the line and its own Skill leave the shared space, the removal is logged, and its archived Cards read it as not a line', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'});
  const kept=card(fake,'pq-learning','archived'); card(fake,'courses');
  db.logged.length=0;
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineRemoved',slug:'pq-learning',archived:1});
  assert.equal(skillOf(fake,'line-pq-learning'),undefined,'its own Skill is gone');
  assert.equal(plainSkill(skillOf(fake,'business-lines')),businessLinesSkill([{slug:'courses',name:'Courses',description:'Offline and live.'}]));
  assert.deepEqual((await readBusinessLines(db,pq)).lines.map(line=>line.slug),['courses']);
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',name:'PQ Learning'}]);
  assert.equal(fake.settings.kanban.tasks.find(one=>one.id===kept.id).tenant,'pq-learning','an archived Card keeps the slug');
  // A removal sent again finds no line; the last line removed leaves business-lines with none.
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineGone'});
  assert.equal((await removeBusinessLine(db,{company:pq,slug:'courses'})).outcome,'businessLineInUse');
  fake.settings.kanban.tasks.filter(one=>one.tenant==='courses').forEach(one=>{ one.status='archived'; });
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'courses'}),{outcome:'businessLineRemoved',slug:'courses',archived:1});
  assert.deepEqual(await readBusinessLines(db,pq),{state:'found',lines:[]});
  for(const key of ['businessLineRemoved','logActBusinessLineRemoved']) assert.notEqual(i18n().t(key),key,key);
 } finally { await fake.close(); }
});

test('a removal cut short is finished when sent again, and a refusal or an unread board writes nothing', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const all=skillOf(fake,'business-lines');
  // The plugin cannot delete: nothing else is written.
  fake.settings.lineSkillRemoveFail=true; db.logged.length=0;
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineFailed'});
  assert.equal(skillOf(fake,'business-lines'),all); assert.deepEqual(db.logged,[]);
  fake.settings.lineSkillRemoveFail=false;
  // Its own Skill already gone (a removal cut short after it): the line is still listed, and is removed.
  fake.settings.skills.get(space).delete('line-pq-learning');
  assert.equal((await removeBusinessLine(db,{company:pq,slug:'pq-learning'})).outcome,'businessLineRemoved');
  assert.deepEqual((await readBusinessLines(db,pq)).lines,[]);
  // An Administrator alone; the refusal writes nothing.
  await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'});
  const refused=session(); const rpc=refused.rpc; refused.rpc=async(name,args)=>name==='check_business_line_removal'?{data:null,error:{message:'businessLineNotAllowed'}}:rpc(name,args);
  assert.deepEqual(await removeBusinessLine(refused,{company:pq,slug:'courses'}),{outcome:'businessLineNotAllowed'});
  assert.ok(skillOf(fake,'line-courses'));
  assert.deepEqual(refused.logged,[]);
 } finally { await fake.close(); }
});

// #1960: the Engine replays an open Conversation's prompt, the auto-loaded lines in it, on every turn. A line made,
// edited or removed asks the plugin to refresh every Agent profile's open sessions once the Skill holds the change and
// it is logged; an unchanged edit, a refused write or a failed write asks nothing.
test('a line made, edited or removed asks every Agent profile to rebuild its open Conversations\' prompt, once, after the Skill and the log', async () => {
 const fake=await withSpace();
 try {
  const main=`co-${pq.replaceAll('-','')}`, agent=`ag-${'b'.repeat(32)}`;
  for(const profile of [main,agent]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}});
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  assert.equal(fake.settings.promptRefreshes.length,1);
  assert.deepEqual(fake.settings.promptRefreshes[0].sort(),[main,agent].sort(),'the main Agent and the other Agent, never the shared space');
  await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'});
  assert.equal(fake.settings.promptRefreshes.length,2);
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Learning ',description:'The online platform.'}),{outcome:'businessLineUnchanged',slug:'pq-learning'});
  assert.equal(fake.settings.promptRefreshes.length,2,'nothing written, nothing refreshed');
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineEdited',slug:'pq-learning'});
  assert.equal(fake.settings.promptRefreshes.length,3);
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'courses'}),{outcome:'businessLineRemoved',slug:'courses',archived:0});
  assert.equal(fake.settings.promptRefreshes.length,4);
  // A refused write is not refreshed.
  const refused=session([],()=>({data:null,error:{message:'businessLineSecret'}}));
  assert.deepEqual(await makeBusinessLine(refused,{company:pq,name:'Other',description:'x'}),{outcome:'businessLineSecret'});
  assert.equal(fake.settings.promptRefreshes.length,4);
  // A write the Engine refuses is not refreshed either.
  fake.settings.skillWriteFail.add('business-lines');
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'Learning',description:'Courses.'}),{outcome:'businessLineFailed'});
  assert.equal(fake.settings.promptRefreshes.length,4);
 } finally { await fake.close(); }
});

test('a refresh the Engine cannot record leaves the line\'s change standing and says open Conversations keep the old lines', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  fake.settings.promptRefreshFail=true;
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'}),{outcome:'businessLineMadeOpenKept',slug:'pq-learning'});
  assert.equal(plainSkill(skillOf(fake,'business-lines')),businessLinesSkill([{slug:'pq-learning',name:'PQ Learning',description:'The online platform.'}]));
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',name:'PQ Learning'}]);
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ-Learning!',description:'Again.'}),{outcome:'businessLineNumberedOpenKept',slug:'pq-learning-2'});
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineEditedOpenKept',slug:'pq-learning'});
  assert.deepEqual(plain((await readBusinessLines(db,pq)).lines),[{slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'},{slug:'pq-learning-2',name:'PQ-Learning!',description:'Again.'}]);
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineRemovedOpenKept',slug:'pq-learning',archived:0});
  assert.deepEqual((await readBusinessLines(db,pq)).lines.map(line=>line.slug),['pq-learning-2']);
  assert.deepEqual(db.logged,[{c:pq,slug:'pq-learning',name:'PQ Learning'},{c:pq,slug:'pq-learning-2',name:'PQ-Learning!'},{c:pq,slug:'pq-learning',old_name:'PQ Learning',name:'PQ Platform'},{c:pq,slug:'pq-learning',name:'PQ Platform'}]);
  // An Engine whose plugin does not answer the route (an older plugin) is told the same way.
  fake.settings.promptRefreshFail=false; fake.settings.bundledPlugin=false;
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'}),{outcome:'businessLineMadeOpenKept',slug:'courses'});
  assert.deepEqual(fake.settings.promptRefreshes,[]);
  for(const key of ['businessLineMadeOpenKept','businessLineNumberedOpenKept','businessLineEditedOpenKept','businessLineRemovedOpenKept']) assert.notEqual(i18n().t(key),key,key);
 } finally { await fake.close(); }
});

// A write that lands but whose audit log refuses is asked for the refresh all the same: the retry answers Taken,
// Unchanged or Gone and asks nothing more, so without it open Conversations would silently keep the old lines.
test('a change whose audit log is refused still asks the refresh, so the retry leaves no open Conversation behind', async () => {
 const fake=await withSpace();
 try {
  const db=session(); const rpc=db.rpc;
  db.rpc=async(name,args)=>name.startsWith('log_business_line')?{data:null,error:{message:'refused'}}:rpc(name,args);
  const line={slug:'pq-learning',name:'PQ Learning',description:'The online platform.'};
  await assert.rejects(makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'}),/log_business_line refused/);
  assert.equal(fake.settings.promptRefreshes.length,1);
  assert.equal(plainSkill(skillOf(fake,'business-lines')),businessLinesSkill([line]));
  assert.deepEqual(await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'}),{outcome:'businessLineTaken'});
  assert.equal(fake.settings.promptRefreshes.length,1,'the retry asks nothing more: the first ask refreshed it');

  await assert.rejects(editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Learning',description:'The online platform.'},name:'PQ Platform',description:'Courses on demand.'}),/log_business_line_edit refused/);
  assert.equal(fake.settings.promptRefreshes.length,2);
  assert.deepEqual(plain((await readBusinessLines(db,pq)).lines),[{slug:'pq-learning',name:'PQ Platform',description:'Courses on demand.'}]);
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{name:'PQ Platform',description:'Courses on demand.'},name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineUnchanged',slug:'pq-learning'});
  assert.equal(fake.settings.promptRefreshes.length,2);

  await assert.rejects(removeBusinessLine(db,{company:pq,slug:'pq-learning'}),/log_business_line_removal refused/);
  assert.equal(fake.settings.promptRefreshes.length,3);
  assert.deepEqual(await readBusinessLines(db,pq),{state:'found',lines:[]});
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning'}),{outcome:'businessLineGone'});
  assert.equal(fake.settings.promptRefreshes.length,3);
 } finally { await fake.close(); }
});

test('an archived Card of a removed line shows its old name, marked as not a line', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  await makeBusinessLine(db,{company:pq,name:'Courses',description:'Offline and live.'});
  card(fake,'pq-learning','archived');
  assert.equal((await removeBusinessLine(db,{company:pq,slug:'pq-learning'})).outcome,'businessLineRemoved');
  const lines=(await readBusinessLines(db,pq)).lines;
  const engine=await companyEngine(pq);
  const archived=await engine.board.archived();
  const {cardLine}=await import('../lib/business-lines-skill.mjs');
  assert.deepEqual(archived.cards.map(one=>cardLine(one.tenant,lines)),[{kind:'other',name:'pq-learning'}]);
 } finally { await fake.close(); }
});

// The plugin's Python, with a stand-in of the Engine's own Skill tools (the dashboard's profile scope, _find_skill,
// _delete_skill and the prompt cache) over a folder of the test's.
const removal=String.raw`
import contextlib, importlib.util, json, pathlib, shutil, sys, types
spec = importlib.util.spec_from_file_location('lines', pathlib.Path(sys.argv[1]) / 'lines.py')
lines = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lines)
root = pathlib.Path(sys.argv[2])
space = 'cs-' + '0' * 31 + '1'
(root / space / 'skills' / 'line-pq-learning').mkdir(parents=True)
(root / space / 'skills' / 'line-pq-learning' / 'SKILL.md').write_text('# PQ Learning')
(root / space / 'skills' / 'business-lines').mkdir(parents=True)
scoped, deleted, cleared = [], [], []
here = {'home': None}
@contextlib.contextmanager
def scope(profile):
    if not (root / profile).exists():
        raise LookupError(f"Profile '{profile}' does not exist.")
    scoped.append(profile); here['home'] = root / profile
    try:
        yield None
    finally:
        here['home'] = None
def find(name):
    path = here['home'] / 'skills' / name
    return {'path': path} if path.exists() else None
failing = {'delete': False}
def delete(name, absorbed_into=None):
    deleted.append([name, absorbed_into])
    if failing['delete']:
        return {'success': False, 'error': 'disk full'}
    shutil.rmtree(here['home'] / 'skills' / name)
    return {'success': True}
skills = types.SimpleNamespace(scope=scope, find=find, delete=delete, cleared=lambda: cleared.append(True))
out = {}
out['removed'] = lines.remove_skill(space, 'pq-learning', skills=skills)
out['again'] = lines.remove_skill(space, 'pq-learning', skills=skills)
for name, call in (('other_profile', lambda: lines.remove_skill('co-' + '0' * 32, 'pq-learning', skills=skills)),
                   ('bad_slug', lambda: lines.remove_skill(space, '../business-lines', skills=skills)),
                   ('none_slug', lambda: lines.remove_skill(space, 'none', skills=skills)),
                   ('missing_space', lambda: lines.remove_skill('cs-' + 'f' * 32, 'pq-learning', skills=skills))):
    try:
        call(); out[name] = 'accepted'
    except Exception as error:
        out[name] = type(error).__name__
(root / space / 'skills' / 'line-courses').mkdir(parents=True)
failing['delete'] = True
try:
    lines.remove_skill(space, 'courses', skills=skills)
except RuntimeError as error:
    out['failed'] = str(error)
out['left'] = sorted(path.name for path in (root / space / 'skills').iterdir())
out['deleted'] = deleted
out['cleared'] = len(cleared)
print(json.dumps(out))
`;

test('the plugin deletes only a line\'s own Skill of a shared space, and a Skill already gone is left', async () => {
 const { spawnSync } = await import('node:child_process');
 const { mkdtempSync, rmSync } = await import('node:fs');
 const { tmpdir } = await import('node:os');
 const { join } = await import('node:path');
 const folder=mkdtempSync(join(tmpdir(),'line-skill-'));
 try {
  const ran=spawnSync('python3',['-c',removal,'lib/engine/gtmworks-plugin',folder],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const out=JSON.parse(ran.stdout);
  assert.deepEqual(out.removed,{space:`cs-${'0'.repeat(31)}1`,slug:'pq-learning',removed:true});
  assert.deepEqual(out.again,{space:`cs-${'0'.repeat(31)}1`,slug:'pq-learning',removed:false});
  assert.deepEqual([out.other_profile,out.bad_slug,out.none_slug,out.missing_space],['ValueError','ValueError','ValueError','LookupError']);
  assert.equal(out.failed,'disk full');
  assert.deepEqual(out.left,['business-lines','line-courses'],'business-lines stays; a failed delete leaves its Skill');
  assert.deepEqual(out.deleted,[['line-pq-learning',''],['line-courses','']]);
  assert.equal(out.cleared,1,'the prompt cache is cleared after a delete only');
 } finally { rmSync(folder,{recursive:true,force:true}); }
});

// A line removed and made again at the same slug is a new line (#3482): a form opened on the old one carries the
// instance it opened, and its edit or removal is refused as gone, the new line left as it is.
test('an edit or a removal opened on a line made again since at the same slug is refused as gone, and the new line stays', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const [old]=(await readBusinessLines(db,pq)).lines;
  assert.match(old.instance,/^[0-9a-f-]{36}$/,'a line made has an instance of its own');
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning',instance:old.instance}),{outcome:'businessLineRemoved',slug:'pq-learning',archived:0});
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  const [fresh]=(await readBusinessLines(db,pq)).lines;
  assert.equal(fresh.slug,'pq-learning'); assert.notEqual(fresh.instance,old.instance,'made again, it is another instance');
  const all=skillOf(fake,'business-lines'); const own=skillOf(fake,'line-pq-learning'); db.logged.length=0;
  const opened={instance:old.instance,name:old.name,description:old.description};
  assert.deepEqual(await editBusinessLine(db,{company:pq,slug:'pq-learning',opened,name:'PQ Platform',description:'Courses on demand.'}),{outcome:'businessLineGone'});
  assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning',instance:old.instance}),{outcome:'businessLineGone'});
  for(const instance of [undefined,null,7]) assert.deepEqual(await removeBusinessLine(db,{company:pq,slug:'pq-learning',instance}),{outcome:'businessLineGone'},String(instance));
  assert.equal(skillOf(fake,'business-lines'),all,'the new line is unchanged'); assert.equal(skillOf(fake,'line-pq-learning'),own,'and so is its Skill');
  assert.deepEqual(db.logged,[]);
  // The form opened on the new line edits and removes it.
  assert.equal((await editBusinessLine(db,{company:pq,slug:'pq-learning',opened:{...opened,instance:fresh.instance},name:'PQ Platform',description:'Courses on demand.'})).outcome,'businessLineEdited');
  assert.equal((await readBusinessLines(db,pq)).lines[0].instance,fresh.instance,'an edit keeps the line\'s instance');
  assert.equal((await removeBusinessLine(db,{company:pq,slug:'pq-learning',instance:fresh.instance})).outcome,'businessLineRemoved');
 } finally { await fake.close(); }
});

test('a line written before instances reads with none, keeps none when the list is written again, and is edited and removed by a form that opened none', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  fake.settings.skills.get(space).set('business-lines',businessLinesSkill([{slug:'courses',name:'Courses',description:'Offline and live.'}]));
  assert.deepEqual((await readBusinessLines(db,pq)).lines,[{slug:'courses',name:'Courses',description:'Offline and live.'}]);
  await makeBusinessLine(db,{company:pq,name:'PQ Learning',description:'The online platform.'});
  assert.equal((await readBusinessLines(db,pq)).lines[0].instance,undefined,'a line made beside it gives it none');
  assert.equal((await editBusinessLine(db,{company:pq,slug:'courses',opened:{instance:'9b2f0c1e-0000-4000-8000-000000000000',name:'Courses',description:'Offline and live.'},name:'Courses',description:'x'})).outcome,'businessLineGone');
  assert.equal((await editBusinessLine(db,{company:pq,slug:'courses',opened:{name:'Courses',description:'Offline and live.'},name:'Courses',description:'Workshops.'})).outcome,'businessLineEdited');
  assert.equal((await removeBusinessLine(db,{company:pq,slug:'courses'})).outcome,'businessLineRemoved');
 } finally { await fake.close(); }
});

// The database not saying which Engine profile is the Company's is a read that failed: the Company is never said to have
// no line, and none is made over the ones it has.
test('lines whose Engine could not be looked up are unread, never none', async () => {
 const fake=await withSpace();
 try {
  const db=session();
  assert.equal((await makeBusinessLine(db,{company:pq,name:'Courses',description:'The courses.'})).outcome,'businessLineMade');
  const lost={...db,rpc:async(name,args)=>name==='company_engine_target'?{data:null,error:{message:'lost'}}:db.rpc(name,args)};
  assert.deepEqual(await readBusinessLines(lost,pq),{state:'unreachable',lines:null});
 } finally { await fake.close(); }
});
