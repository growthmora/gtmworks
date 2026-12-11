'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { revalidatePath } from 'next/cache';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { changeCompanySkill, skillProblems } from '@/lib/company-skills.mjs';
import type { SkillAnswer } from './skill-answer';
// A SKILL.md, uploaded or written, goes into the chosen Agent's own profile in the Engine (#343); lib/company-skills.mjs
// refuses anything else, and the database checks the Role and the text again and logs the write. The text is never logged.
// The answer stays on the page with the form (#1360), so a refused text is still in its box: written with the Skill's
// name, a refusal the page names, the Engine's own sentence when it refused the text, or a failure, logged by its state only.
export const writeSkill=withActionLog('writeSkill',async function writeSkill(form:FormData):Promise<SkillAnswer> {
 const db=await supabase(); const company=String(form.get('company'));
 const file=form.get('file'); const content=file instanceof File?(file.size>128*1024?'':await file.text()):String(form.get('content')||'');
 const {state,name,reason,openKept}=!await actionAllowed(db,'writeSkill',company)?{state:'notAllowed',name:null,reason:undefined,openKept:undefined}:await changeCompanySkill(db,{company,agent:form.get('agent'),content});
 revalidatePath(`/c/${String(form.get('slug'))}/skills`);
 if(state==='written') return {state,name:name||'',...(openKept?{openKept:true as const}:{})};
 if(state==='rejected'&&reason) return {state,reason};
 if(Object.hasOwn(skillProblems,state)) return {state:'problem',problem:skillProblems[state as keyof typeof skillProblems]};
 logActionFailure('writeSkill',{message:state},{});
 return {state:'failed'};
});
