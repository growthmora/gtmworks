import { knowledgeSkill } from './company-knowledge-skill.mjs';

// One shared Skills folder per Company in the bundled Engine (#122, ADR 0016): the Skills of the Company's shared space
// `cs-<company id>`, a profile no Run starts on, holding the Company knowledge (#344), the Skill "company-knowledge",
// whose text only the people who edit it write (lib/company-knowledge-skill.mjs). The space is made once, empty and
// locked, with the Company's own profile (lib/company-profiles.mjs), and every profile reads it through what is written
// into it once as it is made (#1057, spec #1054): the one line that reads the folder and the profile's own lock on the
// Skill. The Skill loads in every session from the install's managed configuration (skills.auto_load, ADR 0040). Nothing
// writes or checks any of it again, so a line an Administrator removes in the Engine's own dashboard stays removed
// (vault decision 0094).
export const knowledge='company-knowledge';
// The shared Skills' names: no profile's own skill may take one, or it would hide the shared one (lib/company-skills.mjs).
export const sharedSkillNames=[knowledge];
// The team's lessons (#122, #345) were the approved rules, written as the shared Skill "team-lessons". The rule record is
// gone (#929): the Skill an install holds keeps its last text, is never written again, and is let go on every profile
// that held it locked by the first start after the update (lib/profile-cleanup.mjs).
export const teamLessons='team-lessons';

// The Company's shared space, as the database derives it (shared_space_profile).
/** @param {string} company */
export const sharedSpace=company=>`cs-${String(company).toLowerCase().replaceAll('-','')}`;

// The Company's shared space with its Skill, empty and locked on the space, made through the Company's Engine: the folder
// every profile of the Company reads, or the state it stopped in. A space and a Skill already there are kept as they are.
/** @param {any} engine the Company's Engine handle @param {string} company
 *  @returns {Promise<{state:'provided',folder:string}|{state:string,folder:null}>} */
export async function provideSharedSpace(engine,company) {
 const skills=engine?.on('default')?.skills;
 if(!skills) return {state:'unreachable',folder:null};
 return skills.provideCompanySpace({name:sharedSpace(company),skill:knowledge,content:knowledgeSkill({})});
}
