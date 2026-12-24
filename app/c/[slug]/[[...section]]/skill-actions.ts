'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { revalidatePath } from 'next/cache';
import { supabase } from '@/lib/supabase';
import { actionPermission } from '@/lib/route-permissions.mjs';
import { changeCompanySkill, skillProblems, skillStops } from '@/lib/company-skills.mjs';
import type { SkillAnswer } from './skill-answer';
// A SKILL.md, uploaded or written (the form sends its text either way), goes into the chosen Agent's own profile in the
// Engine (#343); lib/company-skills.mjs refuses anything else, and the database checks the Role and the text again and
// logs the write. The text is never logged.
// The answer stays on the page with the form (#1360), so a refused text is still in its box: written with the Skill's
// name, a refusal the page names, the Engine's own sentence when it refused the text, what stopped it when gtmworks knows,
// that the Engine may hold it when it was asked and did not say, or a failure. The last three are logged by the state only.
export const writeSkill=withActionLog('writeSkill',async function writeSkill(form:FormData):Promise<SkillAnswer> {
 const db=await supabase(); const company=String(form.get('company'));
 const content=String(form.get('content')||'');
 // A Role that could not be read refuses nobody: the write failed, and the person may press again.
 const may=await actionPermission(db,'writeSkill',company);
 const {state,name,reason,openKept,unsure}=may!=='allowed'?{state:may==='refused'?'notAllowed':'failed',name:null,reason:undefined,openKept:undefined,unsure:undefined}:await changeCompanySkill(db,{company,agent:form.get('agent'),content,replace:form.get('replace')});
 revalidatePath(`/c/${String(form.get('slug'))}/skills`);
 if(state==='written') return {state,name:name||'',...(openKept?{openKept:true as const}:{})};
 if(state==='taken') return {state,name:name||''};
 if(state==='rejected'&&reason) return {state,reason};
 if(Object.hasOwn(skillProblems,state)) return {state:'problem',problem:skillProblems[state as keyof typeof skillProblems]};
 logActionFailure('writeSkill',{message:unsure?`${state}, unsure`:state},{form});
 if(unsure) return {state:'unsure',name:name||''};
 if(Object.hasOwn(skillStops,state)) return {state:'stopped',problem:skillStops[state as keyof typeof skillStops]};
 return {state:'failed'};
});
