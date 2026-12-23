import { randomUUID } from 'node:crypto';
import { companyEngine } from './engine/handle.mjs';
import { oneAtATime } from './one-at-a-time.mjs';
import { sharedSpace } from './shared-skills.mjs';
/** @typedef {import('./business-lines-skill.mjs').LineRecord} LineRecord */
import { businessLinesName as skill, businessLinesSkill, freeSlug, lineSkill, lineSkillName, linesOf, renamedLineSkill, sameName, slugOf, slugShape } from './business-lines-skill.mjs';

// A Company's Business lines (spec #1050, ADR 0038), kept in the Company's Engine as shared Skills of its shared space
// `cs-<company id>` and never in gtmworks's database (ADR 0033):
// - "business-lines", written whole by gtmworks, every line's slug, name and one-line description with the rule an Agent
//   follows to pick a Card's line; every profile auto-loads it and holds it locked (lib/shared-skills.mjs, #1155);
// - "line-<slug>", one per line, made with the line's name and description and left unlocked, so Lead may fill in the
//   line's detail when asked.
// A line's slug is the Engine's `tenant` of its Cards. It is made once from the line's first name and never changes, so
// a rename never moves a Card. gtmworks keeps who may make a line (check_business_line) and the log of each one made.
// A line is removed only while no open Card carries it (#1160); its archived Cards keep the slug and read it as a name
// that is not a line (cardLine).
/** @param {any} db @param {string} company */
const spaceSkills=async(db,company)=>{ const engine=await companyEngine(company,{reader:db}); return engine?.on(engine.profile??'default')?.skills??null; };

// The Company's lines, read from its shared space as the person sees it: found (none when the Company has no line yet),
// none when the Company has no shared space, or the Engine's failure.
/** @param {any} db the person's own session @param {string} company
 *  @returns {Promise<{state:'found'|'none',lines:LineRecord[]}|{state:string,lines:null}>} */
export async function readBusinessLines(db,company) {
 // An Engine that does not answer is an unread list, never an empty one.
 return linesIn(await spaceSkills(db,company).catch(()=>null),company);
}
// The same read through a Company's Engine handle a caller already holds (the board, a Card, the archived list).
/** @param {{profile?:string|null,on:(profile:string)=>any}} engine @param {string} company */
export async function readBusinessLinesOn(engine,company) {
 // Any failure, a handle that throws included, is an unread list.
 return Promise.resolve().then(()=>linesIn(engine.on(engine.profile??'default')?.skills??null,company)).catch(()=>({state:'unreachable',lines:null}));
}
/** @param {any} skills @param {string} company
 *  @returns {Promise<{state:'found'|'none',lines:LineRecord[]}|{state:string,lines:null}>} */
async function linesIn(skills,company) {
 // No Engine handle (its target could not be looked up) is a read that failed, never a Company with no line, as the
 // Company knowledge is read (#1924).
 if(!skills) return {state:'unreachable',lines:null};
 const read=await skills.readShared({space:sharedSpace(company),name:skill});
 if(read.state==='found') return {state:'found',lines:linesOf(read.content)};
 if(read.state==='absent') return {state:'found',lines:[]};
 if(read.state==='missing') return {state:'none',lines:[]};
 return {state:read.state,lines:null};
}

// One app process makes and edits a Company's lines one at a time, so two changes at once never overwrite each other.
const changing=oneAtATime();
const refusals=['businessLineNotAllowed','businessLineEmpty','businessLineTooLong','businessLineInvalid','businessLineSecret'];
// The instance a form opened (#3482): the id of the line it was opened on, or null for a line written before lines had
// one. A line whose instance is not the one opened was removed and made again at its slug meanwhile, and is gone to it.
/** @param {unknown} instance */
const openedInstance=instance=>typeof instance==='string'&&instance?instance:null;
/** @param {{instance?:string}} line @param {unknown} instance */
const sameInstance=(line,instance)=>(line.instance??null)===openedInstance(instance);
// A Skill the Engine now holds as it was sent.
/** @param {{state:string}} write */
const held=write=>write.state==='written'||write.state==='unchanged';
// A write not held: the Engine's refusal of a SKILL.md over its size says which Skill is too long, the whole list or a
// line's own details (#2182); any other failure stays the plain one.
/** @param {{state:string}} write @param {'list'|'own'} which */
const refusalOf=(write,which)=>write.state==='tooLong'?(which==='list'?'businessLineTooLongTogether':'businessLineDetailsTooLong'):'businessLineFailed';

// A line's name and description as the signed-in Administrator gives them, checked by check_business_line (the Role, and
// the text trimmed or refused as empty, too long, on more than one line, or holding a secret), with the Company's
// shared Skills to write them in; or the refusal.
/** @param {any} db @param {string} company @param {unknown} name @param {unknown} description
 *  @returns {Promise<{kept:{name:string,description:string},skills:any}|{outcome:string}>} */
async function checkedLine(db,company,name,description) {
 if(typeof name!=='string'||typeof description!=='string') return {outcome:'businessLineEmpty'};
 const {data:kept,error}=await db.rpc('check_business_line',{c:company,name,description});
 if(error) return {outcome:refusals.includes(error.message)?error.message:'businessLineFailed'};
 if(typeof kept?.name!=='string'||typeof kept?.description!=='string') return {outcome:'businessLineFailed'};
 const skills=await spaceSkills(db,company).catch(()=>null);
 if(!skills) return {outcome:'businessLineFailed'};
 return {kept:{name:kept.name,description:kept.description},skills};
}
// The Company's lines as they are now, read inside a change; or why there are none to change.
/** @param {any} db @param {string} company @returns {Promise<{lines:LineRecord[]}|{outcome:string}>} */
async function linesNow(db,company) {
 const read=await readBusinessLines(db,company);
 if(read.state==='none') return {outcome:'businessLineNoSpace'};
 if(!read.lines) return {outcome:'businessLineFailed'};
 return {lines:read.lines};
}

// A line made by the signed-in Administrator (`db` is their session): check_business_line checks the Role, and answers
// the name and description trimmed or refuses one empty, too long, on more than one line, or holding a secret. A name a
// line already has is refused; a name whose slug another line holds is numbered, and the answer says so. The line's own
// Skill is made first, then business-lines is written whole with it, then the line is logged under the person's name,
// then every Agent's open Conversations are asked to rebuild their prompt (#1960). The line is given an instance of its
// own, so a form opened on a line once at the same slug never lands on it (#3482).
/** @param {any} db @param {{company:string,name:unknown,description:unknown}} line
 *  @returns {Promise<{outcome:'businessLineMade'|'businessLineNumbered'|'businessLineMadeOpenKept'|'businessLineNumberedOpenKept',slug:string}|{outcome:string}>} */
export async function makeBusinessLine(db,{company,name,description}) {
 const checked=await checkedLine(db,company,name,description);
 if('outcome' in checked) return checked;
 const {kept,skills}=checked;
 return changing(company,async()=>{
  const now=await linesNow(db,company);
  if('outcome' in now) return now;
  if(now.lines.some(line=>sameName(line.name)===sameName(kept.name))) return {outcome:'businessLineTaken'};
  const line={slug:freeSlug(kept.name,now.lines),...kept,instance:randomUUID()};
  const space=sharedSpace(company);
  const own=await skills.writeShared({space,name:lineSkillName(line.slug),content:lineSkill(line)});
  if(!held(own)) return {outcome:refusalOf(own,'own')};
  const list=await skills.writeShared({space,name:skill,content:businessLinesSkill([...now.lines,line])});
  if(!held(list)) {
   // A write not held may still have landed (its read-back failed): business-lines is read again to tell (#1242), and a
   // list that names the line is the line made. One that does not (or none at all, a Company's first line) would leave
   // the line's own Skill listed by none, read by Agents in the Skills index and written over by the next line at its
   // slug: it leaves the shared space first, while it still holds what was written here (Lead may have written into it
   // since). A list that cannot be read leaves it, since the line may stand.
   const after=await skills.readShared({space,name:skill});
   const listed=after.state==='found'&&linesOf(after.content).some(one=>one.slug===line.slug);
   if(!listed) {
    if(after.state==='found'||after.state==='absent') {
     const mine=await skills.readShared({space,name:lineSkillName(line.slug)});
     if(mine.state==='found'&&mine.content===lineSkill(line)) await skills.removeLineSkill({space,slug:line.slug});
    }
    return {outcome:refusalOf(list,'list')};
   }
  }
  const {error:unlogged}=await db.rpc('log_business_line',{c:company,slug:line.slug,name:line.name});
  // The Engine replays an open Conversation's prompt, the auto-loaded lines in it, on every turn: each one rebuilds it on
  // its next turn once asked. A refresh that cannot be asked leaves the line standing, and the person is told that the
  // Conversations already open keep the old lines until a new chat. It is asked even when the log below refuses: the
  // Skill already holds the line, so a retry must not leave open Conversations on the old lines.
  const refreshed=await skills.refreshPrompts();
  if(unlogged) throw new Error('log_business_line refused');
  const made=line.slug===slugOf(line.name)?'businessLineMade':'businessLineNumbered';
  return {outcome:refreshed.state==='refreshed'?made:`${made}OpenKept`,slug:line.slug};
 });
}

// A line's name and description edited by the signed-in Administrator (#1159): the same check as a line made, and a name
// another line has is refused. The slug stays, so no Card moves. The line's own Skill is given the new name and
// description and keeps the detail written in it (made again when it is gone), then business-lines is written whole with
// the line in its place, then the edit is logged under the person's name, then every Agent's open Conversations are asked
// to rebuild their prompt (#1960); when business-lines is found still holding the old description, the line's own Skill
// is put back as it was, and no refresh is asked. An edit that changes nothing writes nothing. The edit
// carries the name and description its form opened (`opened`): a line that differs now was changed by another
// Administrator meanwhile, and the edit is refused with the line as it is now, so it never replaces words its editor did
// not see (#1437). The check is made inside the Company's one-at-a-time change, so two edits opened on the same line
// cannot both land. `opened` is only compared, never kept. It names the line's instance too (#3482): a line removed and
// made again at the slug since the form opened is another line, and the edit is refused as gone.
/** @param {any} db @param {{company:string,slug:unknown,opened:unknown,name:unknown,description:unknown}} edit
 *  @returns {Promise<{outcome:'businessLineEdited'|'businessLineEditedOpenKept'|'businessLineUnchanged',slug:string}|{outcome:'businessLineChanged',slug:string,line:{slug:string,name:string,description:string}}|{outcome:string}>} */
export async function editBusinessLine(db,{company,slug,opened,name,description}) {
 // An edit that does not say what it opened (a tab of the build before #1437) cannot be checked, and is refused first.
 const seen=/** @type {{instance?:unknown,name?:unknown,description?:unknown}|null} */(typeof opened==='object'?opened:null);
 if(typeof seen?.name!=='string'||typeof seen.description!=='string') return {outcome:'businessLineFailed'};
 const checked=await checkedLine(db,company,name,description);
 if('outcome' in checked) return checked;
 const {kept,skills}=checked;
 if(typeof slug!=='string'||!slugShape.test(slug)) return {outcome:'businessLineGone'};
 return changing(company,async()=>{
  const now=await linesNow(db,company);
  if('outcome' in now) return now;
  const before=now.lines.find(line=>line.slug===slug);
  if(!before||!sameInstance(before,seen.instance)) return {outcome:'businessLineGone'};
  if(now.lines.some(line=>line.slug!==slug&&sameName(line.name)===sameName(kept.name))) return {outcome:'businessLineTaken'};
  if(before.name===kept.name&&before.description===kept.description) return {outcome:'businessLineUnchanged',slug};
  if(before.name!==seen.name||before.description!==seen.description) return {outcome:'businessLineChanged',slug,line:before};
  const line={...before,...kept};
  const space=sharedSpace(company);
  const own=await skills.readShared({space,name:lineSkillName(slug)});
  if(own.state!=='found'&&own.state!=='absent') return {outcome:'businessLineFailed'};
  const content=own.state==='found'?renamedLineSkill(own.content,before,line):lineSkill(line);
  const ownWrite=await skills.writeShared({space,name:lineSkillName(slug),content});
  if(!held(ownWrite)) return {outcome:refusalOf(ownWrite,'own')};
  const lines=businessLinesSkill(now.lines.map(one=>one.slug===slug?line:one));
  const written=await skills.writeShared({space,name:skill,content:lines});
  const refusal=refusalOf(written,'list');
  if(!held(written)) {
   // A write not held may still have landed (its read-back failed): business-lines is read again to tell (#1242).
   const after=await skills.readShared({space,name:skill});
   if(after.state!=='found') return {outcome:refusal};
   if(after.content!==lines) {
    // business-lines still holds the old description, which the next edit looks for: the line's own Skill goes back as
    // it was, so an edit sent again with a revised description finds it and leaves one description. Both calls answer a
    // state and never throw; an Engine that refuses this write too leaves the Skill as the edit wrote it.
    if(linesOf(after.content).some(one=>one.slug===slug&&one.description===before.description)) {
     // As it was only while it still holds what this edit wrote. Lead may have written its detail into it since: then the
     // edit's own part, the name and description, goes back to the line's, and Lead's detail stays (a retry finds the old
     // description to replace, so the Skill keeps one).
     const mine=await skills.readShared({space,name:lineSkillName(slug)});
     if(mine.state==='found'&&mine.content===content) {
      if(own.state==='found') await skills.writeShared({space,name:lineSkillName(slug),content:own.content});
      else await skills.removeLineSkill({space,slug});
     }
     else if(mine.state==='found') {
      const back=renamedLineSkill(mine.content,line,before);
      if(back!==mine.content) await skills.writeShared({space,name:lineSkillName(slug),content:back});
     }
    }
    return {outcome:refusal};
   }
  }
  const {error:unlogged}=await db.rpc('log_business_line_edit',{c:company,slug,old_name:before.name,name:line.name});
  // The edit stands whether or not the refresh can be recorded; the person is told which (#1960). Asked even when the
  // log below refuses: the Skill already holds the edit, so a retry must not leave open Conversations behind.
  const refreshed=await skills.refreshPrompts();
  if(unlogged) throw new Error('log_business_line_edit refused');
  return {outcome:refreshed.state==='refreshed'?'businessLineEdited':'businessLineEditedOpenKept',slug};
 });
}

// Who may count a line's Cards or remove it: an Administrator (check_business_line_removal), asked before the Engine is
// read; or the refusal.
/** @param {any} db @param {string} company @returns {Promise<{outcome:string}|null>} */
async function mayRemove(db,company) {
 const {error}=await db.rpc('check_business_line_removal',{c:company});
 if(!error) return null;
 return {outcome:error.message==='businessLineNotAllowed'?'businessLineNotAllowed':'businessLineFailed'};
}
// The Company's Engine for a count or a removal by the signed-in Administrator, with the line's slug checked; or why not.
/** @param {any} db @param {string} company @param {unknown} slug
 *  @returns {Promise<{engine:any,slug:string}|{outcome:string}>} */
async function removalEngine(db,company,slug) {
 const refused=await mayRemove(db,company);
 if(refused) return refused;
 if(typeof slug!=='string'||!slugShape.test(slug)) return {outcome:'businessLineGone'};
 const engine=await companyEngine(company,{reader:db}).catch(()=>null);
 return engine?{engine,slug}:{outcome:'businessLineFailed'};
}
// The Cards on the Company's Engine's boards that carry the line's slug as their tenant, open (on a board, done ones
// included) and archived, every Card counted whoever it is given to and whichever board it is on (#2162); null when a
// board cannot be read.
/** @param {any} engine @param {string} slug @returns {Promise<{open:number,archived:number}|null>} */
async function cardsUnder(engine,slug) {
 const listed=await engine.boards.list();
 if(listed.state!=='found') return null;
 let open=0,archived=0;
 for(const board of listed.boards) {
  const [on,gone]=await Promise.all([engine.boardFor(board.slug).read(),engine.boardFor(board.slug).archived()]).catch(()=>[null,null]);
  if(on?.state!=='found'||gone?.state!=='found') return null;
  /** @param {{tenant?:string|null}[]} cards */
  const under=cards=>cards.filter(card=>card.tenant===slug).length;
  open+=under(on.cards); archived+=under(gone.cards);
 }
 return {open,archived};
}

// How many Cards carry a line, told to the Administrator before they confirm its removal (#1160): open and archived.
/** @param {any} db @param {{company:string,slug:unknown}} line
 *  @returns {Promise<{outcome:'businessLineCards',open:number,archived:number}|{outcome:string}>} */
export async function countBusinessLineCards(db,{company,slug}) {
 const ready=await removalEngine(db,company,slug);
 if('outcome' in ready) return ready;
 const count=await cardsUnder(ready.engine,ready.slug);
 return count?{outcome:'businessLineCards',...count}:{outcome:'businessLineCardsUnread'};
}

// A line removed by the signed-in Administrator (#1160): refused while an open Card carries it, with how many do. With
// none open, the line's own Skill leaves the shared space first, then business-lines is written whole without the line,
// then the removal is logged under the person's name, then every Agent's open Conversations are asked to rebuild their
// prompt (#1960). In that order a removal cut short is finished by the same removal
// sent again: a line still listed whose own Skill is gone is removed as one that has it. Archived Cards keep the slug.
// The count and the writes are not one step on the Engine: a Card an Agent makes under the slug in between stays under
// it, and reads as a name that is not a line, which a person can move to another line (#1162). The removal names the
// instance its confirmation opened (#3482): a line made again at the slug since is another line, and is not removed.
/** @param {any} db @param {{company:string,slug:unknown,instance?:unknown}} line
 *  @returns {Promise<{outcome:'businessLineRemoved'|'businessLineRemovedOpenKept',slug:string,archived:number}|{outcome:'businessLineInUse',open:number}|{outcome:string}>} */
export async function removeBusinessLine(db,{company,slug,instance}) {
 const ready=await removalEngine(db,company,slug);
 if('outcome' in ready) return ready;
 const {engine}=ready;
 const skills=engine.on(engine.profile??'default')?.skills;
 if(!skills) return {outcome:'businessLineFailed'};
 return changing(company,async()=>{
  const now=await linesNow(db,company);
  if('outcome' in now) return now;
  const line=now.lines.find(one=>one.slug===slug);
  if(!line||!sameInstance(line,instance)) return {outcome:'businessLineGone'};
  const count=await cardsUnder(engine,slug);
  if(!count) return {outcome:'businessLineCardsUnread'};
  if(count.open) return {outcome:'businessLineInUse',open:count.open};
  const space=sharedSpace(company);
  const own=await skills.removeLineSkill({space,slug});
  if(own.state!=='removed'&&own.state!=='absent') return {outcome:own.state==='older'?'agentsOlder':'businessLineFailed'};
  const list=await skills.writeShared({space,name:skill,content:businessLinesSkill(now.lines.filter(one=>one.slug!==slug))});
  if(!held(list)) return {outcome:refusalOf(list,'list')};
  const {error:unlogged}=await db.rpc('log_business_line_removal',{c:company,slug,name:line.name});
  // The removal stands whether or not the refresh can be recorded; the person is told which (#1960). Asked even when the
  // log below refuses: the Skills already lost the line, so a retry must not leave open Conversations behind.
  const refreshed=await skills.refreshPrompts();
  if(unlogged) throw new Error('log_business_line_removal refused');
  return {outcome:refreshed.state==='refreshed'?'businessLineRemoved':'businessLineRemovedOpenKept',slug,archived:count.archived};
 });
}
