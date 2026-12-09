'use server';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Revoke an Outside assistant (#2134, ADR 0051): the signed-in person's own grant, through Supabase Auth's own call, which
// deletes the assistant's sessions and refresh tokens, so its very next /mcp call is refused. The last-use row goes with
// it, so a new grant starts fresh. The auth server keeps the call to the person's own grants.
export const revokeOutsideAssistant=withActionLog('revokeOutsideAssistant',async function revokeOutsideAssistant(clientId:string) {
 const db = await supabase();
 if (!await actionAllowed(db,'revokeOutsideAssistant')) return 'settingsAssistantFailed';
 if (!isUuid(clientId)) return 'settingsAssistantFailed';
 const { data: { user } } = await db.auth.getUser();
 if (!user) return 'settingsAssistantFailed';
 const { error } = await db.auth.oauth.revokeGrant({ clientId });
 if (error) return 'settingsAssistantFailed';
 const { error: forgetError } = await db.from('outside_assistant_uses').delete().eq('person_id', user.id).eq('client_id', clientId);
 if (forgetError) console.error('Outside assistant: its last use was not forgotten:', forgetError.message || 'unknown error');
 return '';
});
