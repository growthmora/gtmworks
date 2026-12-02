import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readRoutineChoices } from '@/lib/agent-routines.mjs';

// What one Agent's Routine may be given (#1258): the models the Company's Providers offer that Agent's profile, the model
// it runs on when given none, and the Agent's Skills, read from the Engine when the person opens a Routine to change it
// and kept nowhere. Only those who may change a Routine (an Owner or a Manager) are answered; anyone else is refused
// before the Engine is asked.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'routineNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company'); const agent=request.nextUrl.searchParams.get('agent');
  if(!company||!uuid.test(company)||!agent||!uuid.test(agent)) return reply({error:'routineInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-routines/choices/route.ts','GET',company,user.id)) return reply({error:'routineNotAllowed'},403);
  const read=await readRoutineChoices(db,{company,agent});
  if(read.state==='found') return reply({agentModel:read.agentModel,models:read.models,skills:read.skills});
  if(read.state==='missing') return reply({error:'routineNotFound'},404);
  if(read.state==='invalid') return reply({error:'routineInvalid'},400);
  return reply({error:'routineFailed'},read.state==='unreachable'||read.state==='noEngine'?503:502);
 } catch { return reply({error:'routineFailed'},500); }
}
