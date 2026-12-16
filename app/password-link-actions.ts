'use server';
import { withActionLog, logActionFailure } from '@/lib/diagnostics.mjs';
import { supabase } from '@/lib/supabase';
import { actionPermission } from '@/lib/route-permissions.mjs';
import { appUrl } from '@/lib/app-origin.mjs';
import { generateLinkSecret, linkSecretHash, passwordLink } from '@/lib/company-link.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { memberRefusal } from '@/lib/member-refusal.mjs';


// An Administrator or a Manager makes a password link for a Member from the Team page (#954, ADR 0019). The secret is
// made here and its hash alone goes to the database, with the maker's own session, so make_password_link checks who
// asks and refuses a Manager's link for an Administrator. The link comes back once, to be copied, and is kept nowhere.
// The answer's error is a catalogue key, never the database's text: a Member no longer in the team, or a reader whose Role
// no longer allows it, is told so (#3465, lib/member-refusal.mjs), and the table is drawn again.
export const makePasswordLink=withActionLog('makePasswordLink',async function makePasswordLink(company:string,person:string):Promise<{link?:string,error?:string}> {
 const db=await supabase();
 const may=await actionPermission(db,'makePasswordLink',company);
 if(may!=='allowed') return {error:may==='refused'?'memberNotAllowedNow':'passwordLinkFailed'};
 if(!isUuid(person)) return {error:'passwordLinkFailed'};
 const secret=generateLinkSecret();
 const {error}=await db.rpc('make_password_link',{c:company,person,link_hash:linkSecretHash(secret)});
 if(error) {
  logActionFailure('makePasswordLink',{code:error.code,message:'make_password_link refused'});
  return {error:error.message==='passwordLinkInstallOwner'?'passwordLinkInstallOwner':memberRefusal(error)==='memberGone'?'memberGone':error.code==='42501'?'passwordLinkNotAllowed':'passwordLinkFailed'};
 }
 return {link:passwordLink(appUrl('/').origin,secret)};
});
