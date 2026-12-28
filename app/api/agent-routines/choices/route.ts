import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readRoutineChoices } from '@/lib/agent-routines.mjs';
import { readAfterChoices } from '@/lib/routine-after.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What one Agent's Routine may be given (#1258): the models the Company's Providers offer that Agent's profile, the model
// it runs on when given none, the Agent's Skills, and how it may run (#3707: its toolsets, the Engine's channels, its other
// Routines), read from the Engine when the person opens a Routine to change it
// and kept nowhere. Only those who may change a Routine (an Owner or a Manager) are answered; anyone else is refused
// before the Engine is asked.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'routineNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company'); const agent=request.nextUrl.searchParams.get('agent');
  if(!isUuid(company)||!isUuid(agent)) return reply({error:'routineInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-routines/choices/route.ts','GET',company,user.id)) return reply({error:'routineNotAllowed'},403);
  // For one Routine, every Agent's Routines it may start after (#5426), told to an Administrator alone.
  const [read,starts]=await Promise.all([readRoutineChoices(db,{company,agent}),readAfterChoices(db,{company,agent,routine:request.nextUrl.searchParams.get('routine')}).catch(()=>null)]);
  if(read.state==='found') return reply({agentModel:read.agentModel,models:read.models,skills:read.skills,toolsets:read.toolsets,targets:read.targets,routines:read.routines,starts});
  if(read.state==='missing') return reply({error:'routineNotFound'},404);
  if(read.state==='invalid') return reply({error:'routineInvalid'},400);
  return reply({error:'routineFailed'},read.state==='unreachable'||read.state==='noEngine'?503:502);
 } catch { return reply({error:'routineFailed'},500); }
}
