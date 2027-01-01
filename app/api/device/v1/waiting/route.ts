import { supabase } from '@/lib/supabase';
import { asOneRequest } from '@/lib/one-request.mjs';
import { ReadFailed } from '@/lib/read-failed';
import { routePermission } from '@/lib/route-permissions.mjs';
import { waitingEverywhere } from '@/lib/waiting-everywhere';

export const dynamic = 'force-dynamic';
const reply=(body:object,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});

// What waits on the signed-in person in every Company of this install, asked by the Desktop program with the install's own
// sign-in (#5797, ADR 0115). It names the person, so the program never takes one person's list for another's.
export const GET=()=>asOneRequest(async()=>{
 const db=await supabase(); const {data:{user},error}=await db.auth.getUser();
 // A sign-in service that did not answer says nobody signed out.
 if(error&&(error.name==='AuthRetryableFetchError'||(error.status??0)>=500||error.status===429)) return reply({error:'waitingUnread'},503);
 if(!user) return reply({error:'signedOut'},401);
 const allowed=await routePermission(db,'app/api/device/v1/waiting/route.ts','GET',null,user.id);
 if(allowed!=='allowed') return allowed==='failed'?reply({error:'waitingUnread'},503):reply({error:'notAllowed'},403);
 try { return reply({person:user.id,companies:await waitingEverywhere(db,user.id)}); }
 catch(failed) { if(failed instanceof ReadFailed) return reply({error:'waitingUnread'},503); throw failed; }
});
