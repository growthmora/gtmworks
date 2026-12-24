import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's Add-ons as Settings › Add-ons asks for them while the updater has a request or an Add-on's data is being
// deleted (#1367, app/settings-addons.tsx). Read on a timer, so a GET and never a server action (lib/person-use.mjs).
export const dynamic='force-dynamic';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'notAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'failed'},400);
  if(!await routeAllowed(db,'app/api/addons/route.ts','GET',company,user.id)) return reply({error:'notAllowed'},403);
  const {data,error}=await db.rpc('company_addons',{c:company});
  return error||!Array.isArray(data)?reply({error:'failed'},502):reply({rows:data});
 } catch { return reply({error:'failed'},502); }
}
