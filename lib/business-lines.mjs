import { companyEngine } from './engine/handle.mjs';
import { oneAtATime } from './one-at-a-time.mjs';
import { sharedSpace } from './shared-skills.mjs';
import { businessLinesName as skill, businessLinesSkill, freeSlug, lineSkill, lineSkillName, linesOf, sameName, slugOf } from './business-lines-skill.mjs';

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
 return linesIn(skills,company);
}
// The same read through a Company's Engine handle a caller already holds (the board, a Card, the archived list).
/** @param {{profile?:string|null,on:(profile:string)=>any}} engine @param {string} company */
export async function readBusinessLinesOn(engine,company) {
 // Any failure, a handle that throws included, is an unread list.
 return Promise.resolve().then(()=>linesIn(engine.on(engine.profile??'default')?.skills??null,company)).catch(()=>({state:'unreachable',lines:null}));
}
/** @param {any} skills @param {string} company
 *  @returns {Promise<{state:'found'|'none',lines:{slug:string,name:string,description:string}[]}|{state:string,lines:null}>} */
async function linesIn(skills,company) {
 if(!skills) return {state:'none',lines:[]};
 const read=await skills.readShared({space:sharedSpace(company),name:skill});
 if(read.state==='found') return {state:'found',lines:linesOf(read.content)};
 if(read.state==='absent') return {state:'found',lines:[]};
 if(read.state==='missing') return {state:'none',lines:[]};
 return {state:read.state,lines:null};
}

// One app process makes a Company's lines one at a time, so two made at once never overwrite each other.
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
