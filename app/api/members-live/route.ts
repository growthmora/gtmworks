import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { permissionFor, requiredFor, routePermissions } from '@/lib/route-permissions.mjs';
import { roleAtLeast } from '@/lib/member-roles.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { membersToldApart } from '@/lib/same-name.mjs';

// What the open Members page asks every 5 seconds while its Administrator or Manager looks at it (#3993,
// app/members-live.ts): the Company's active Members, the Administrator's pending Invite links, and the links they made
// that a Person has joined with. A read that fails is left out of the answer, so the page keeps what it shows and asks
// again. A GET, never a server action: an action is a person's own press, so on a timer an open Members page kept the
// server in use and its automatic update waiting for a quiet hour (lib/person-use.mjs), and a lost one put the notice of
// a failed press on the page every time (lib/failure-notice.tsx).
export const dynamic='force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'notAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'failed'},400);
  const {permission,role}=await permissionFor(db,requiredFor(routePermissions,'app/api/members-live/route.ts','GET'),company,user.id);
  if(permission==='failed') return reply({error:'failed'},503);
  if(permission==='refused') return reply({error:'notAllowed'},403);
  const owner=roleAtLeast(role,'owner');
  const [members,links,joins]=await Promise.all([
   db.from('members').select('person_id,role,people(name,username)').eq('company_id',company).is('removed_at',null).then(({data,error})=>error?undefined:membersToldApart(data||[])),
   // Only an Administrator reads the pending and joined links; a Manager's poll leaves them out.
   owner?db.rpc('pending_invite_links',{c:company}).then(({data,error})=>error?undefined:data||[]):undefined,
   owner?db.rpc('invite_link_joins',{c:company}).then(({data,error})=>error?undefined:data||[]):undefined,
  ]);
  return reply({...(members?{members}:{}),...(links?{links}:{}),...(joins?{joins}:{})});
 } catch { return reply({error:'failed'},502); }
}
