import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { companySkillHeld } from '@/lib/company-skill-hub.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Whether the Skill a box offered in a chat is installed by now (#4563), for a box its reply left: whoever installed it, there
// or on the Skills screen, the box says so to every Member who sees the Agent. `installed` is null when the Engine did not say.
// The press itself is /api/skill-hub's install, an Administrator's alone.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const asked=request.nextUrl.searchParams; const company=asked.get('company');
  if(!isUuid(company)) return reply({error:'skillHubInvalid'},400);
  if(!await routeAllowed(db,'app/api/skill-box/route.ts','GET',company,user.id)) return reply({error:'skillHubNotAllowed'},403);
  const held=await companySkillHeld(db,{company:company!,agent:asked.get('agent'),identifier:asked.get('skill')});
  return held.state==='found'?reply({installed:held.installed}):reply({error:'skillHubFailed'},held.state==='invalid'?400:held.state==='notOwn'?404:502);
 } catch { return reply({error:'skillHubFailed'},502); }
}
