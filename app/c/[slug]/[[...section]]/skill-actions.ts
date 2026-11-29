'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { changeCompanySkill, skillProblems } from '@/lib/company-skills.mjs';
// Back to the skills screen: done, a refusal it names, or a failure, which is logged by its state only.
function skillsScreen(action:string,path:string,state:string,done:string) {
 revalidatePath(path);
 const refused=Object.hasOwn(skillProblems,state);
 if(state!==done&&!refused) logActionFailure(action,{message:state},{});
 redirect(state===done?path:refused?`${path}?refused=${state}`:`${path}?failed=1`);
}
// A SKILL.md, uploaded or written, goes into the chosen Agent's own profile in the Engine (#343); lib/company-skills.mjs
// refuses anything else, and the database checks the Role and the text again and logs the write. The text is never logged.
export const writeSkill=withActionLog('writeSkill',async function writeSkill(form:FormData) {
 const db=await supabase(); const company=String(form.get('company')); const path=`/c/${String(form.get('slug'))}/skills`;
 const file=form.get('file'); const content=file instanceof File?(file.size>128*1024?'':await file.text()):String(form.get('content')||'');
 const {state}=!await actionAllowed(db,'writeSkill',company)?{state:'notAllowed'}:await changeCompanySkill(db,{company,agent:form.get('agent'),content});
 skillsScreen('writeSkill',path,state,'written');
});
