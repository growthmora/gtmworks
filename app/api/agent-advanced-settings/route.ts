import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readAdvancedSettings } from '@/lib/agent-advanced-settings.mjs';

// An Agent's Advanced settings (#1211): every setting the Engine publishes for the Agent's own profile, read by the
// browser after the page is drawn (ADR 0030), for an Administrator alone (lib/route-permissions.mjs). The request runs as
// the signed-in person, so an Agent hidden from them is not found. It answers as a Settings part does ({data,readAt}),
// so the page reads it through the same queue (app/settings-part-read.tsx); an Engine that did not answer comes back as
// its state with no settings, and the browser keeps its last good read. Nothing is written, in gtmworks or the Engine.
const file='app/api/agent-advanced-settings/route.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'settingNotAllowed'},401);
  const query=request.nextUrl.searchParams;
  const company=query.get('company'); const agent=query.get('agent');
  if(typeof company!=='string'||!uuid.test(company)||typeof agent!=='string'||!uuid.test(agent)) return reply({error:'settingInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'settingNotAllowed'},403);
  const readAt=Date.now();
  return reply({data:await readAdvancedSettings(db,{company,agent}),readAt});
 } catch { return reply({error:'settingFailed'},502); }
}
