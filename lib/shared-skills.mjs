import { knowledgeSkill, knowledgeSkillUpdated } from './company-knowledge-skill.mjs';
import { businessLinesName, businessLinesSkill, businessLinesSkillUpdated, isLineSkillName } from './business-lines-skill.mjs';
import { isTaskDraftsSkill, taskDraftsName, taskDraftsSkill, taskDraftsSkillUpdated } from './task-drafts-skill.mjs';

// One shared Skills folder per Company in the bundled Engine (#122, ADR 0016): the Skills of the Company's shared space
// `cs-<company id>`, a profile no Run starts on. It holds the Company's locked Skills (`lockedSkills`): the Company
// knowledge (#344), the Skill "company-knowledge", whose parts the people who edit it write and whose head gtmworks
// writes (lib/company-knowledge-skill.mjs), and the Business lines (spec #1050), the Skill "business-lines", whose text
// gtmworks writes whole as an Administrator makes, edits or removes a line (#1157), and the rule that a draft has one copy,
// its Task's description (#2959), the Skill "task-drafts", whose text gtmworks writes whole. The space is made once with every one
// of them locked, with the Company's own profile (lib/company-profiles.mjs), and every profile reads them through what is
// written into it once as it is made (#1057, spec #1054): the one line that reads the folder and the profile's own lock
// on each Skill. Each loads in every session from the install's managed configuration (skills.auto_load, ADR 0040).
// Nothing writes or checks any of it again, so a line an Administrator removes in the Engine's own dashboard stays
// removed (vault decision 0094). A profile or a space made before a Skill joined the list is given it once, by the first
// start after the update (lib/profile-cleanup.mjs, #1155, docs/engine-probes/locked-skills.md), and a space made before a
// head gtmworks changed is given the new one the same way (#2060). A lock that stopped part way is finished by a later
// start, where the Engine's own lock record shows it never landed, and one a person took off stays off (#2983).
const knowledge='company-knowledge';
// The business-lines Skill a Company with no line holds: every Card is whole-Company work (lib/business-lines-skill.mjs).
export const noBusinessLines=businessLinesSkill([]);
// The Company's locked shared Skills, each with the text a new space starts it with, in the order the managed
// configuration loads them (scripts/engine-managed.yml skills.auto_load, held to this list by tests/agent-toolsets.test.mjs).
// `update` is the same text with the head this release writes, every part and line kept: an existing space gets a changed
// head once, at the first start after the update (#2060). `owns`, where a Skill has it, tells gtmworks's own text from a
// Skill of the name the space held before the name was reserved, which is renamed with its text kept (#2959, #2983).
export const lockedSkills=[
 {name:knowledge,content:knowledgeSkill({}),update:knowledgeSkillUpdated},
 {name:businessLinesName,content:noBusinessLines,update:businessLinesSkillUpdated},
 {name:taskDraftsName,content:taskDraftsSkill,update:taskDraftsSkillUpdated,owns:isTaskDraftsSkill}
];
// The locked shared Skills' names, each locked on every profile (lib/company-profiles.mjs).
export const sharedSkillNames=lockedSkills.map(skill=>skill.name);
// Whether a name is a shared Skill's: a locked one, or any Business line's own, `line-<slug>`, which is in the shared
// space too, unlocked (spec #1050), whether the line is made yet or not. No profile's own Skill may take
// one, or the profile's copy would hide the shared one from that Agent (docs/engine-probes/locked-skills.md question 6,
// #1206; lib/company-skills.mjs).
/** @param {string} name */
export const isSharedSkillName=name=>sharedSkillNames.includes(name)||isLineSkillName(name);
// The team's lessons (#122, #345) were the approved rules, written as the shared Skill "team-lessons". The rule record is
// gone (#929): the Skill an install holds keeps its last text, is never written again, and is let go on every profile
// that held it locked by the first start after the update (lib/profile-cleanup.mjs).
export const teamLessons='team-lessons';

// The Company's shared space, as the database derives it (shared_space_profile).
/** @param {string} company */
export const sharedSpace=company=>`cs-${String(company).toLowerCase().replaceAll('-','')}`;

// The Company's shared space with its locked Skills, each empty and locked on the space, made through the Company's
// Engine: the folder every profile of the Company reads, or the state it stopped in. A space and a Skill already there are
// kept as they are; a Skill the space lacks is made, so the first start after an update gives an older space a new one.
/** @param {any} engine the Company's Engine handle @param {string} company
 *  @returns {Promise<{state:'provided',folder:string}|{state:string,folder:null}>} */
export async function makeSharedSpace(engine,company) {
 const skills=engine?.on('default')?.skills;
 if(!skills) return {state:'unreachable',folder:null};
 return skills.provideCompanySpace({name:sharedSpace(company),skills:lockedSkills});
}

// #1155: the first start after an update that adds a locked Skill gives a space made before it that Skill, empty and
// locked on the space (lib/profile-cleanup.mjs). A Skill the space holds keeps everything it has and takes the head this
// release writes, made from the text the Engine reads just before that write, so a save that landed meanwhile is kept
// (#2060); a later start finds the head already there and writes nothing. #2983: a Skill the space already holds whose
// space lock never landed (the lock was refused after the Skill was written) is locked now, and one whose lock a person took
// off stays unlocked: the space's own lock record in the Engine says which (lib/engine/skills.mjs finishSpaceLock).
// Answers held when the space holds every locked Skill, missing when the Engine has no space yet, or the state a write or
// lock stopped in. `given` names the Skills the space lacked and is given now (a head written over one it already held is
// not counted); `held` names every locked Skill of gtmworks's own the space holds, which each profile is locked on unless
// its own record says otherwise. A Skill of a reserved name that gtmworks did not write is renamed to <name>-own and the
// space given gtmworks's own (#2983, vault decision 0192); `renamed` names each one, for the Activity log. `unfinished`
// names each locked Skill this pass could not finish (not renamed, written, read or locked), which the start tries again
// while the others go ahead.
/** @param {any} engine the Company's Engine handle @param {string} company
 *  @returns {Promise<{state:'held',given:string[],held:string[],renamed:{from:string,to:string}[],unfinished:string[]}|{state:string}>} */
export async function completeSharedSpace(engine,company) {
 const skills=engine?.on('default')?.skills;
 if(!skills) return {state:'unreachable'};
 const space=sharedSpace(company);
 const given=[];
 const held=[];
 const renamed=[];
 const unfinished=[];
 // #3126: a rename an earlier start made in the space and did not log (its answer lost, or the worker stopped) is kept on
 // the space's record in the Engine until it is logged, and handed to the Activity log with this start's; one that start
 // stopped part way is finished first, before a Skill is written on its name.
 const kept=await skills.keptReserved({target:space});
 // A record the Engine does not answer now may hold a rename not logged or one stopped part way: the space waits for a
 // later start, as a write that fails does. A space not made yet has no record, and its writes say so.
 if(kept.state!=='kept'&&kept.state!=='missing') return {state:kept.state};
 // The names whose rename is still part way after this start's try: nothing is written on them, or the Skill moved off
 // one would be taken, at the next start, for a Skill made on the name since and moved again under another name.
 const stuck=new Set();
 if(kept.state==='kept'&&kept.unfinished.length) {
  const resumed=await skills.freeReserved({target:space,names:kept.unfinished});
  if(resumed.state==='freed') { renamed.push(...resumed.renamed); for(const name of resumed.unfinished) stuck.add(name); }
  else { console.error('Shared space rename not finished:',space,kept.unfinished,resumed.state); for(const name of kept.unfinished) stuck.add(name); }
 }
 for(const {name,content,update,owns} of lockedSkills) {
  if(stuck.has(name)) { unfinished.push(name); continue; }
  const written=await skills.writeShared({space,name,content,onlyNew:true});
  if(written.state==='written') {
   const locked=await skills.lockSpace({space,skill:name});
   if(locked.state!=='locked') return {state:locked.state};
   given.push(name);
   held.push(name);
   continue;
  }
  if(written.state!=='unchanged') return {state:written.state};
  // A Skill the space holds takes the head it lacks, and one that already has it is unchanged. A head the Engine cannot
  // write now leaves the Skill as it was and the next start tries again: no lock waits on it, and the Skills this pass
  // gave are still in the answer.
  let read=false, foreign=false;
  const updated=await skills.writeShared({space,name,content,update:text=>{ read=true; foreign=!!owns&&!owns(text); return update(text); }});
  if(updated.state!=='written'&&updated.state!=='unchanged') console.error('Shared Skill not updated:',name,updated.state);
  if(foreign) {
   // #2983 (vault decision 0192): a Skill of the reserved name gtmworks did not write (an Administrator's hub Skill installed
   // before the name was reserved) is renamed to <name>-own, its text kept and still shared, and the space is given
   // gtmworks's own Skill under the name, locked there like any it lacked.
   const freed=await skills.freeReserved({target:space,names:[name]});
   // A Skill the plugin did move is reported even when another Skill on the name stayed, so its Activity line is written once.
   if(freed.state==='freed') renamed.push(...freed.renamed);
   if(freed.state!=='freed'||freed.unfinished.length||!freed.renamed.length) { console.error('Shared Skill name held by a Skill gtmworks did not write, not renamed:',space,name,freed.state); unfinished.push(name); continue; }
   const made=await skills.writeShared({space,name,content,onlyNew:true});
   if(made.state!=='written') { console.error('Shared Skill not written after its name was freed:',space,name,made.state); unfinished.push(name); continue; }
   // Locked unless the space's record already says otherwise: a lock an Administrator took off the name stays off.
   const locked=await skills.finishSpaceLock({space,skill:name});
   if(locked.state!=='locked'&&locked.state!=='unchanged') { console.error('Shared Skill lock not placed:',space,name,locked.state); unfinished.push(name); continue; }
   given.push(name);
   held.push(name);
   continue;
  }
  // A Skill whose text was not read now may be one gtmworks did not write: it is not locked, here or on any profile,
  // until a start reads it. A lock the Engine cannot place or read now is tried by the next start the same way, and the
  // Skills this pass gave keep their profile locks.
  if(!read) { unfinished.push(name); continue; }
  const finished=await skills.finishSpaceLock({space,skill:name});
  if(finished.state!=='locked'&&finished.state!=='unchanged') { console.error('Shared Skill lock not finished:',space,name,finished.state); unfinished.push(name); continue; }
  held.push(name);
 }
 if(kept.state==='kept') renamed.push(...kept.renamed);
 return {state:'held',given,held,renamed:renamed.filter((row,at)=>renamed.findIndex(({from,to})=>from===row.from&&to===row.to)===at),unfinished};
}
