import { knowledgeSkill } from './company-knowledge-skill.mjs';
import { businessLinesName, businessLinesSkill, lineSkillName } from './business-lines-skill.mjs';

// One shared Skills folder per Company in the bundled Engine (#122, ADR 0016): the Skills of the Company's shared space
// `cs-<company id>`, a profile no Run starts on. It holds the Company's locked Skills (`lockedSkills`): the Company
// knowledge (#344), the Skill "company-knowledge", whose text only the people who edit it write
// (lib/company-knowledge-skill.mjs), and the Business lines (spec #1050), the Skill "business-lines", whose text gtmworks
// writes whole as an Administrator makes, edits or removes a line (#1157). The space is made once with every one of them
// locked, with the Company's own profile (lib/company-profiles.mjs), and every profile reads them through what is written
// into it once as it is made (#1057, spec #1054): the one line that reads the folder and the profile's own lock on each
// Skill. Each loads in every session from the install's managed configuration (skills.auto_load, ADR 0040). Nothing
// writes or checks any of it again, so a line an Administrator removes in the Engine's own dashboard stays removed
// (vault decision 0094). A profile or a space made before a Skill joined the list is given it once, by the first start
// after the update (lib/profile-cleanup.mjs, #1155, docs/engine-probes/locked-skills.md).
const knowledge='company-knowledge';
// The business-lines Skill a Company with no line holds: every Card is whole-Company work (lib/business-lines-skill.mjs).
export const noBusinessLines=businessLinesSkill([]);
// The Company's locked shared Skills, each with the text a new space starts it with, in the order the managed
// configuration loads them (scripts/engine-managed.yml skills.auto_load, held to this list by tests/agent-toolsets.test.mjs).
export const lockedSkills=[{name:knowledge,content:knowledgeSkill({})},{name:businessLinesName,content:noBusinessLines}];
// The locked shared Skills' names, each locked on every profile (lib/company-profiles.mjs).
export const sharedSkillNames=lockedSkills.map(skill=>skill.name);
// Each Business line's own Skill, `line-<slug>`, is in the shared space too, unlocked (spec #1050).
const lineSkillPrefix=lineSkillName('');
// Whether a name is a shared Skill's: a locked one, or any line's own, made yet or not. No profile's own Skill may take
// one, or the profile's copy would hide the shared one from that Agent (docs/engine-probes/locked-skills.md question 6,
// #1206; lib/company-skills.mjs).
/** @param {string} name */
export const isSharedSkillName=name=>sharedSkillNames.includes(name)||name.startsWith(lineSkillPrefix);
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
// locked on the space (lib/profile-cleanup.mjs). A Skill the space holds is read and left as it is, so a later start
// writes nothing; a Company whose space is not made yet gets every Skill when it is (makeSharedSpace). Answers held when
// the space holds every locked Skill (`given` names those written now), missing when the Engine has no space yet, or the
// state a write stopped in.
/** @param {any} engine the Company's Engine handle @param {string} company
 *  @returns {Promise<{state:'held',given:string[]}|{state:string}>} */
export async function completeSharedSpace(engine,company) {
 const skills=engine?.on('default')?.skills;
 if(!skills) return {state:'unreachable'};
 const space=sharedSpace(company);
 const given=[];
 for(const {name,content} of lockedSkills) {
  const written=await skills.writeShared({space,name,content,onlyNew:true});
  if(written.state==='unchanged') continue;
  if(written.state!=='written') return {state:written.state};
  const locked=await skills.lockSpace({space,skill:name});
  if(locked.state!=='locked') return {state:locked.state};
  given.push(name);
 }
 return {state:'held',given};
}
