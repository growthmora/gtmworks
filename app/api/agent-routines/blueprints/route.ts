import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readRoutineBlueprints } from '@/lib/agent-routines.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Engine's blueprints one Agent's Routine may be made from (#3707): ready-made Routines, each a form of a few slots,
// read from the Agent's own profile when the person opens the form and kept nowhere. Only those who may add a Routine (an
// Owner or a Manager) are answered; anyone else is refused before the Engine is asked.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'routineNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company'); const agent=request.nextUrl.searchParams.get('agent');
  if(!isUuid(company)||!isUuid(agent)) return reply({error:'routineInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-routines/blueprints/route.ts','GET',company,user.id)) return reply({error:'routineNotAllowed'},403);
  const read=await readRoutineBlueprints(db,{company,agent});
  if(read.state==='found') return reply({blueprints:read.blueprints});
  if(read.state==='missing') return reply({error:'routineNotFound'},404);
  if(read.state==='invalid') return reply({error:'routineInvalid'},400);
  return reply({error:'routineFailed'},read.state==='unreachable'||read.state==='noEngine'?503:502);
 } catch { return reply({error:'routineFailed'},500); }
}
