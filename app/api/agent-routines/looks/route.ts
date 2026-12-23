import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readRoutineLooks } from '@/lib/agent-routines.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What a Routine may look at before it runs (#4204): the kinds of record the Agent's own App has, or with `kind` the fields
// of one that a filter may use, read from the App with no model when a person opens the choice and kept nowhere. Only those
// who may change a Routine (an Owner or a Manager) are answered; anyone else is refused before the Engine is asked.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'routineNotAllowed'},401);
  const asked=request.nextUrl.searchParams; const company=asked.get('company'); const agent=asked.get('agent');
  if(!isUuid(company)||!isUuid(agent)) return reply({error:'routineInvalid'},400);
  if(!await routeAllowed(db,'app/api/agent-routines/looks/route.ts','GET',company,user.id)) return reply({error:'routineNotAllowed'},403);
  const read=await readRoutineLooks(db,{company,agent,source:asked.get('source'),kind:asked.get('kind')});
  if(read.state==='found') return reply('kinds' in read?{kinds:read.kinds}:{fields:read.fields});
  if(read.state==='missing') return reply({error:'routineNotFound'},404);
  if(read.state==='invalid') return reply({error:'routineInvalid'},400);
  if(read.state==='older') return reply({error:'agentsOlder'},409);
  if(read.state==='noApp') return reply({error:'routineLookNoApp'},409);
  return reply({error:'routineLookUnread'},read.state==='unreachable'||read.state==='noEngine'?503:502);
 } catch { return reply({error:'routineFailed'},500); }
}
