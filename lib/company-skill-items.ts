import 'server-only';
import { supabase } from './supabase';
import { readSkillsPage } from './company-skills.mjs';
import { seenAgents } from './engine/handle.mjs';
import type { AgentSkills } from './skills-page.mjs';

// The Skills page's Agents (#2039), each with the Skills read now from its profile in the Engine, named by their own
// SKILL.md (lib/company-skills.mjs readSkillsPage). null when the Engine or the database cannot be read; it never rejects.
export async function companySkillsPage(company:string):Promise<AgentSkills[]|null> {
 try { return await readSkillsPage(await supabase(),{company}); }
 catch { return null; }
}

// The Agents a SKILL.md may be written for from Add a skill (#2039): each the person sees that has a profile of its own,
// read from the database alone, so the page knows it without asking the Engine. Empty when it cannot be read.
export async function companySkillWriters(company:string):Promise<{id:string,name:string}[]> {
 try { return ((await seenAgents(await supabase(),company))||[]).filter(row=>row.own===true).map(row=>({id:row.agent,name:row.name})); }
 catch { return []; }
}
