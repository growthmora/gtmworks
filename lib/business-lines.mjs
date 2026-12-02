import { companyEngine } from './engine/handle.mjs';
import { oneAtATime } from './one-at-a-time.mjs';
import { sharedSpace } from './shared-skills.mjs';
import { businessLinesName as skill, businessLinesSkill, freeSlug, lineSkill, lineSkillName, linesOf, renamedLineSkill, sameName, slugOf, slugShape } from './business-lines-skill.mjs';

// A Company's Business lines (spec #1050, ADR 0038), kept in the Company's Engine as shared Skills of its shared space
// `cs-<company id>` and never in gtmworks's database (ADR 0033):
// - "business-lines", written whole by gtmworks, every line's slug, name and one-line description with the rule an Agent
//   follows to pick a Card's line; every profile auto-loads it and holds it locked (lib/shared-skills.mjs, #1155);
// - "line-<slug>", one per line, made with the line's name and description and left unlocked, so Lead may fill in the
//   line's detail when asked.
// A line's slug is the Engine's `tenant` of its Cards. It is made once from the line's first name and never changes, so
// a rename never moves a Card. gtmworks keeps who may make a line (check_business_line) and the log of each one made.
/** @param {any} db @param {string} company */
const spaceSkills=async(db,company)=>{ const engine=await companyEngine(company,{reader:db}); return engine?.on(engine.profile??'default')?.skills??null; };

// The Company's lines, read from its shared space as the person sees it: found (none when the Company has no line yet),
// none when the Company has no shared space, or the Engine's failure.
/** @param {any} db the person's own session @param {string} company
 *  @returns {Promise<{state:'found'|'none',lines:{slug:string,name:string,description:string}[]}|{state:string,lines:null}>} */
export async function readBusinessLines(db,company) {
 // An Engine that does not answer is an unread list, never an empty one.
 const skills=await spaceSkills(db,company).catch(()=>undefined);
 if(skills===undefined) return {state:'unreachable',lines:null};
 if(!skills) return {state:'none',lines:[]};
 const read=await skills.readShared({space:sharedSpace(company),name:skill});
 if(read.state==='found') return {state:'found',lines:linesOf(read.content)};
 if(read.state==='absent') return {state:'found',lines:[]};
 if(read.state==='missing') return {state:'none',lines:[]};
 return {state:read.state,lines:null};
}

// One app process makes and edits a Company's lines one at a time, so two changes at once never overwrite each other.
const making=oneAtATime();
const refusals=['businessLineNotAllowed','businessLineEmpty','businessLineTooLong','businessLineInvalid','businessLineSecret'];

// A line made by the signed-in Administrator (`db` is their session): check_business_line checks the Role, and answers
// the name and description trimmed or refuses one empty, too long, on more than one line, or holding a secret. A name a
// line already has is refused; a name whose slug another line holds is numbered, and the answer says so. The line's own
// Skill is made first, then business-lines is written whole with it, then the line is logged under the person's name.
/** @param {any} db @param {{company:string,name:unknown,description:unknown}} line
 *  @returns {Promise<{outcome:'businessLineMade'|'businessLineNumbered',slug:string}|{outcome:string}>} */
export async function makeBusinessLine(db,{company,name,description}) {
 if(typeof name!=='string'||typeof description!=='string') return {outcome:'businessLineEmpty'};
 const {data:kept,error}=await db.rpc('check_business_line',{c:company,name,description});
 if(error) return {outcome:refusals.includes(error.message)?error.message:'businessLineFailed'};
 if(typeof kept?.name!=='string'||typeof kept?.description!=='string') return {outcome:'businessLineFailed'};
 const skills=await spaceSkills(db,company).catch(()=>null);
 if(!skills) return {outcome:'businessLineFailed'};
 return making(company,async()=>{
  const read=await readBusinessLines(db,company);
  if(read.state==='none') return {outcome:'businessLineNoSpace'};
  if(!read.lines) return {outcome:'businessLineFailed'};
  if(read.lines.some(line=>sameName(line.name)===sameName(kept.name))) return {outcome:'businessLineTaken'};
  const line={slug:freeSlug(kept.name,read.lines),name:kept.name,description:kept.description};
  const space=sharedSpace(company);
  const own=await skills.writeShared({space,name:lineSkillName(line.slug),content:lineSkill(line)});
  if(own.state!=='written'&&own.state!=='unchanged') return {outcome:'businessLineFailed'};
  const all=await skills.writeShared({space,name:skill,content:businessLinesSkill([...read.lines,line])});
  if(all.state!=='written'&&all.state!=='unchanged') return {outcome:'businessLineFailed'};
  const {error:unlogged}=await db.rpc('log_business_line',{c:company,slug:line.slug,name:line.name});
  if(unlogged) throw new Error('log_business_line refused');
  return {outcome:line.slug===slugOf(line.name)?'businessLineMade':'businessLineNumbered',slug:line.slug};
 });
}

// A line's name and description edited by the signed-in Administrator (#1159): the same check as a line made, and a name
// another line has is refused. The slug stays, so no Card moves. The line's own Skill is given the new name and
// description and keeps the detail written in it (made again when it is gone), then business-lines is written whole with
// the line in its place, then the edit is logged under the person's name. An edit that changes nothing writes nothing.
/** @param {any} db @param {{company:string,slug:unknown,name:unknown,description:unknown}} edit
 *  @returns {Promise<{outcome:'businessLineEdited'|'businessLineUnchanged',slug:string}|{outcome:string}>} */
export async function editBusinessLine(db,{company,slug,name,description}) {
 if(typeof name!=='string'||typeof description!=='string') return {outcome:'businessLineEmpty'};
 const {data:kept,error}=await db.rpc('check_business_line',{c:company,name,description});
 if(error) return {outcome:refusals.includes(error.message)?error.message:'businessLineFailed'};
 if(typeof kept?.name!=='string'||typeof kept?.description!=='string') return {outcome:'businessLineFailed'};
 if(typeof slug!=='string'||!slugShape.test(slug)) return {outcome:'businessLineGone'};
 const skills=await spaceSkills(db,company).catch(()=>null);
 if(!skills) return {outcome:'businessLineFailed'};
 return making(company,async()=>{
  const read=await readBusinessLines(db,company);
  if(read.state==='none') return {outcome:'businessLineNoSpace'};
  if(!read.lines) return {outcome:'businessLineFailed'};
  const before=read.lines.find(line=>line.slug===slug);
  if(!before) return {outcome:'businessLineGone'};
  if(read.lines.some(line=>line.slug!==slug&&sameName(line.name)===sameName(kept.name))) return {outcome:'businessLineTaken'};
  if(before.name===kept.name&&before.description===kept.description) return {outcome:'businessLineUnchanged',slug};
  const line={slug,name:kept.name,description:kept.description};
  const space=sharedSpace(company);
  const own=await skills.readShared({space,name:lineSkillName(slug)});
  if(own.state!=='found'&&own.state!=='absent') return {outcome:'businessLineFailed'};
  const content=own.state==='found'?renamedLineSkill(own.content,before,line):lineSkill(line);
  const ownWritten=await skills.writeShared({space,name:lineSkillName(slug),content});
  if(ownWritten.state!=='written'&&ownWritten.state!=='unchanged') return {outcome:'businessLineFailed'};
  const all=await skills.writeShared({space,name:skill,content:businessLinesSkill(read.lines.map(one=>one.slug===slug?line:one))});
  if(all.state!=='written'&&all.state!=='unchanged') return {outcome:'businessLineFailed'};
  const {error:unlogged}=await db.rpc('log_business_line_edit',{c:company,slug,old_name:before.name,name:line.name});
  if(unlogged) throw new Error('log_business_line_edit refused');
  return {outcome:'businessLineEdited',slug};
 });
}
