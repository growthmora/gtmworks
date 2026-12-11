'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { revokeOwnOutsideAssistant } from '@/lib/outside-assistant.mjs';

// Revoke an Outside assistant (#2134, ADR 0051): the signed-in person's own grant (revokeOwnOutsideAssistant, which the Plan
// board's Applications page uses too), so its very next /mcp call is refused.
export const revokeOutsideAssistant=withActionLog('revokeOutsideAssistant',async function revokeOutsideAssistant(clientId:string) {
 const db = await supabase();
 if (!await actionAllowed(db,'revokeOutsideAssistant')) return 'settingsAssistantFailed';
 return await revokeOwnOutsideAssistant(db, clientId) ? '' : 'settingsAssistantFailed';
});

// An Administrator ends one Member's Outside assistant (#2140, ADR 0051): revoke_company_outside_assistant checks the
// Administrator's Role and that the person is still a Member of the Company again, marks the grant revoked and deletes
// its sessions, so the assistant's very next /mcp call is refused. `grantedAt` is the grant the page listed, so a
// replacement approved since is not ended from a stale page. The client stays, as another Member may hold it.
export const revokeCompanyOutsideAssistant=withActionLog('revokeCompanyOutsideAssistant',async function revokeCompanyOutsideAssistant(company:string,person:string,clientId:string,grantedAt:string) {
 const db = await supabase();
 if (!await actionAllowed(db,'revokeCompanyOutsideAssistant',company)) return 'settingsAssistantFailed';
 if (!isUuid(company)||!isUuid(person)||!isUuid(clientId)||!Number.isFinite(Date.parse(grantedAt))) return 'settingsAssistantFailed';
 const { error } = await db.rpc('revoke_company_outside_assistant',{c:company,person,client:clientId,granted:grantedAt});
 if (error) return 'settingsAssistantFailed';
 return '';
});

