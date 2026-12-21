'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { saveKnowledge, type KnowledgeOutcome } from '@/lib/company-knowledge-skill.mjs';

// One part of the Company knowledge (#27), saved as the signed-in person into the shared Skill company-knowledge
// (#344, lib/company-knowledge-skill.mjs). check_company_knowledge checks the Role again, trims the text and refuses
// one that is too long or looks like a secret, and a save over text changed since `opened` is refused (#1359); each edit is logged. The old and new text are kept in the Company's log, readable only by Roles that may read the knowledge (#3996). Returns a message key.
export const saveCompanyKnowledge=withActionLog('saveCompanyKnowledge',async function saveCompanyKnowledge(company:string,part:string,opened:string,body:string):Promise<KnowledgeOutcome> {
 const db=await supabase();
 if(!await actionAllowed(db,'saveCompanyKnowledge',company)) return 'companyKnowledgeNotAllowed';
 return saveKnowledge(db,{company,part,opened,body});
});
