import 'server-only';
import { supabase } from './supabase';
import { readSkillsPage } from './company-skills.mjs';
import type { SkillAgent } from './skills-page.mjs';

// The Skills page's Agents (#2039), each with the Skills read now from its profile in the Engine, named by their own
// SKILL.md (lib/company-skills.mjs readSkillsPage). null when the Engine or the database cannot be read; it never rejects.
export async function companySkillsPage(company:string):Promise<SkillAgent[]|null> {
 try { return await readSkillsPage(await supabase(),{company}); }
 catch { return null; }
}
