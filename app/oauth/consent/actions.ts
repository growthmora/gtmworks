'use server';
import { redirect } from 'next/navigation';
import { withActionLog } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionAllowed } from '@/lib/route-permissions.mjs';

// The consent screen's Approve and Deny (#2134, ADR 0051): Supabase Auth's own calls, from the signed-in person's own
// session. Approve issues the code the client exchanges for its token; Deny sends it access_denied and issues nothing.
export const decideOutsideAssistant=withActionLog('decideOutsideAssistant',async function decideOutsideAssistant(formData:FormData) {
 const authorizationId = String(formData.get('authorization_id') || '');
 const consent = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`;
 const db = await supabase();
 if (!await actionAllowed(db,'decideOutsideAssistant')) redirect(`/sign-in?next=${encodeURIComponent(consent)}`);
 if (!authorizationId) redirect('/');
 const decision = formData.get('decision');
 if (decision !== 'approve' && decision !== 'deny') redirect(`${consent}&failed=1`);
 const { data, error } = decision === 'deny'
  ? await db.auth.oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })
  : await db.auth.oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true });
 if (error || !data?.redirect_url) redirect(`${consent}&failed=1`);
 redirect(data.redirect_url);
});
