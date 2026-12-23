import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { companyEngine } from '@/lib/engine/handle.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Whether a Company's Agents still run an earlier version than this app (#4491), for the line that says a capability needs
// the newer one (app/agents-older.tsx), which asks this while it is drawn so that it goes away by itself. `version` tells
// one update from the next and says nothing else. Null when the Engine did not answer. Any Member of the Company.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'agentsOlderUnread'},400);
  if(!await routeAllowed(db,'app/api/agents-older/route.ts','GET',company,user.id)) return reply({error:'agentsOlderUnread'},403);
  const engine=await companyEngine(company,{reader:db});
  const runs=await engine?.on(engine.profile??'default')?.plugin.runs();
  return reply({older:runs?.older??null,version:runs?.version??null});
 } catch { return reply({error:'agentsOlderUnread'},502); }
}
