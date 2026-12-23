import { knowledgeParts } from './company-knowledge.mjs';
import { companyEngine } from './engine/handle.mjs';
import { oneAtATime } from './one-at-a-time.mjs';

// The Company knowledge (#27, #344) is kept in the bundled Engine, as the shared Skill "company-knowledge" of the
// Company's shared space `cs-<company id>` (ADR 0016): every Agent profile of the Company
// auto-loads it (lib/shared-skills.mjs), so no Run is told it. gtmworks keeps who may edit it (check_company_knowledge,
// log_company_knowledge) and the log of each edit with its text, readable only by Roles that may read the knowledge (#3996).
const skill='company-knowledge';
const spaceOf=company=>`cs-${String(company).replaceAll('-','')}`;
const marker=part=>`<!-- part: ${part} -->`;
const markers=new RegExp(`^<!-- part: (${knowledgeParts.map(([part])=>part).join('|')}) -->\\n## [^\\n]*\\n`,'m');

// The head this release writes, and the one before it (#2060): a space made before this head keeps every part and takes
// the new head once, at the first start after the update (lib/shared-skills.mjs). A Skill whose head is not the previous
// one is left as it is.
const previousHead=`---\nname: ${skill}\ndescription: What every agent of the company must know\n---\nThe company keeps the knowledge below for all of its agents. Follow it in all your work for this company. Its people keep it up to date, so do not save it to your memory.\n\n`;
const head=`---\nname: ${skill}\ndescription: What every agent of the company must know\n---\nThe company keeps the knowledge below for all of its agents. Follow it in all your work for this company. Its people keep it up to date, so do not save it to your memory: Administrators and Managers edit it in Settings › Company knowledge, and the Skill is locked on purpose. When someone asks you to save something here, never tell them to unlock anything or to use a command or a switch; hand them the exact text to paste in Settings › Company knowledge instead.\n\n`;
// The Skill with this release's head in place of the previous one, every part as it was.
/** @param {string} content */
export const knowledgeSkillUpdated=content=>String(content).startsWith(previousHead)?head+String(content).slice(previousHead.length):String(content);
// The Skill: each part that has text under its heading, in the parts' order, each opened by a marker the reader splits on.
// The head says where a person changes it (#2060): the Agent once repeated the Engine's refusal for its own Desktop, which
// no gtmworks person has, so it says the page, who edits it, and to hand the person the text to paste there.
/** @param {Record<string,string>} parts */
export function knowledgeSkill(parts) {
 const sections=knowledgeParts.filter(([part])=>parts[part]).map(([part,,heading])=>`${marker(part)}\n## ${heading}\n${parts[part]}\n`);
 return sections.length?head+sections.join('\n'):`${head}None yet.\n`;
}
/** @param {string} content @returns {Record<string,string>} */
const partsOf=content=>{
 const pieces=content.split(markers); const parts={};
 for(let at=1;at<pieces.length;at+=2) if(pieces[at+1].trim()) parts[pieces[at]]=pieces[at+1].trim();
 return parts;
};

// found (with each part that has text), none when the Company has no shared space yet, or the Engine's failure. No Engine
// handle (its target could not be looked up, or no Engine is reached) is a read that failed, never an empty page: the
// editor closes after a save only on a good read, so a false empty one would end it on text that is not there (#1924).
// The Company's shared space, reached through the Company's Engine as the person sees it (the Engine handle).
/** @param {any} db @param {string} company */
const spaceSkills=async(db,company)=>{ const engine=await companyEngine(company,{reader:db}); return engine?.on(engine.profile??'default')?.skills??null; };

/** @param {any} db the person's own session @param {string} company @returns {Promise<{state:string,parts:Record<string,string>|null}>} */
export async function readKnowledge(db,company) {
 const skills=await spaceSkills(db,company).catch(()=>null);
 if(!skills) return {state:'failed',parts:null};
 const read=await skills.readShared({space:spaceOf(company),name:skill});
 if(read.state==='found') return {state:'found',parts:partsOf(read.content)};
 if(read.state==='absent') return {state:'found',parts:{}};
 if(read.state==='missing') return {state:'none',parts:{}};
 return {state:read.state,parts:null};
}

// One app process serializes a Company's saves, so two parts saved at once never overwrite each other.
const saving=oneAtATime();

const refusals=['companyKnowledgeNotAllowed','companyKnowledgeInvalid','companyKnowledgeTooLong','companyKnowledgeSecret'];
// One part saved as the signed-in person (`db` is their session): check_company_knowledge checks the Role, the part and
// the text and answers it trimmed; the same text as the Skill holds changes nothing; an empty one clears the part. The
// save carries the text its editor opened (`opened`): a part the Skill holds otherwise now was changed by someone else
// meanwhile, and the save is refused so it never replaces words its editor did not see (#1359). The check is made inside
// the Company's one-at-a-time save, so two saves opened on the same text cannot both land. The edit is logged once the
// Engine holds it, then every Agent's open Conversations are asked to read it from their next turn (#1923). The old and new
// text are kept in the Company's log, readable only by people who may read the knowledge (#3996). Returns a message key.
/** @param {any} db @param {{company:string,part:unknown,opened:unknown,body:unknown}} edit */
export async function saveKnowledge(db,{company,part,opened,body}) {
 if(typeof part!=='string'||typeof body!=='string'||typeof opened!=='string') return 'companyKnowledgeInvalid';
 const {data:kept,error}=await db.rpc('check_company_knowledge',{c:company,part,body});
 if(error) return refusals.includes(error.message)?error.message:'companyKnowledgeFailed';
 const skills=typeof kept==='string'?await spaceSkills(db,company):null;
 if(typeof kept!=='string'||!skills) return 'companyKnowledgeFailed';
 return saving(company,async()=>{
  const read=await readKnowledge(db,company);
  if(read.state!=='found'||!read.parts) return 'companyKnowledgeFailed';
  const held=read.parts[part]??'';
  if(held===kept) return 'companyKnowledgeUnchanged';
  if(held!==opened.trim()) return 'companyKnowledgeChanged';
  const parts={...read.parts,[part]:kept};
  const written=await skills.writeShared({space:spaceOf(company),name:skill,content:knowledgeSkill(parts)});
  // The five pages are one Skill: a size the Engine refuses is the whole knowledge's, never this page's (#1925).
  if(written.state==='tooLong') return 'companyKnowledgeTooLongTogether';
  if(written.state!=='written'&&written.state!=='unchanged') return 'companyKnowledgeFailed';
  const {error:unlogged}=await db.rpc('log_company_knowledge',{c:company,part,cleared:!kept,old_text:held,new_text:kept});
  // The Engine replays an open Conversation's prompt, the knowledge in it, on every turn: each one rebuilds it on its
  // next turn once asked (#1923). A refresh that cannot be asked leaves the save standing, and the person is told that
  // the Conversations already open keep the old text until a new chat. It is asked even when the log below refuses, as a
  // business line's is: the Skill already holds the text, and a retry of it changes nothing and asks nothing.
  const refreshed=await skills.refreshPrompts();
  if(unlogged) throw new Error('log_company_knowledge refused');
  if(refreshed.state!=='refreshed') return kept?'companyKnowledgeSavedOpenKept':'companyKnowledgeClearedOpenKept';
  return kept?'companyKnowledgeSaved':'companyKnowledgeCleared';
 });
}
