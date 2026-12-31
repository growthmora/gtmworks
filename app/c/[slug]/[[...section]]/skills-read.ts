import type { ScreenRead } from '@/lib/screen-read';
import { screenReader } from '@/lib/screen-reader';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { companySkillsPage, companySkillWriters } from '@/lib/company-skill-items';
import { skillsModel, type PageAgent, type PageSkill } from '@/lib/skills-page.mjs';
import { sectionBack, type Asked } from './section-read';

export type SkillsScreen={
 company:string,
 /** Whether the reader may switch a Skill, and whether they may add one. */
 manage:boolean,canAdd:boolean,
 /** Add a skill, open: the Agents a SKILL.md may be written for, and whether the skills hub is offered. Null on the list. */
 adding:{writers:{id:string,name:string}[],hub:boolean}|null,
 /** Every Agent's Skills, read from the Engine now; null when it cannot be read, which the page says, and on Add a skill. */
 skills:{agents:PageAgent[],skills:PageSkill[]}|null,
};

/** All that Skills is drawn from (#2039): its list, or Add a skill (`add`) for a person who may add one, which reads no
 * Agent's Skills. */
export async function skillsScreen({slug,add,asked}:{slug:string,add:boolean,asked:Asked}):Promise<ScreenRead<SkillsScreen>> {
 const {reader,ends}=await screenReader(slug,sectionBack(slug,'skills',asked));
 if(ends) return ends;
 const {user,company,role}=reader;
 // Written by an Owner or a Manager into an Agent's own profile; the hub is an Administrator's.
 const manage=roleAtLeast(role,'manager'), hub=roleAtLeast(role,'owner');
 const writers=manage?await companySkillWriters(company.id):[];
 const canAdd=writers.length>0||hub, adding=add&&canAdd;
 const agents=adding?null:await companySkillsPage(company.id);
 return {kind:'screen',person:user.id,data:{company:company.id,manage,canAdd,adding:adding?{writers,hub}:null,skills:agents&&skillsModel(agents)}};
}
