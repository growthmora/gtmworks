import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { removeAgentForGood } from '@/lib/agent-removal.mjs';

const columns='id,company_id,connection_id,name,speciality,is_default';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
async function respond(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'hermesNotAllowed'},401);
  const writing=request.method==='POST';
  if(writing&&(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers))) return reply({error:'hermesNotAllowed'},403);
  const raw=writing?await request.text():''; if(raw.length>4000) return reply({error:'hermesAgentFailed'},400);
  const body=writing?JSON.parse(raw):Object.fromEntries(request.nextUrl.searchParams);
  if(typeof body.company!=='string'||!uuid.test(body.company)) return reply({error:'hermesAgentFailed'},400);
  const {data:company}=await db.from('companies').select('id').eq('id',body.company).maybeSingle();
  if(!company) return reply({error:'hermesAgentNotFound'},404);
  if(!await routeAllowed(db,'app/api/hermes-agents/route.ts',request.method,body.company,user.id)) return reply({error:'hermesNotAllowed'},403);
  if(writing) {
   // Removing an Agent. The main Agent is the Company's own and is refused; the database decides that once more. An
   // intent from an older page is refused unless it is a removal, so a cached "Make it main" can never remove its Agent.
   if(body.intent!==undefined&&body.intent!=='remove') return reply({error:body.intent==='default'?'hermesMainAgent':'hermesAgentFailed'},body.intent==='default'?409:400);
   if(typeof body.agent!=='string'||!uuid.test(body.agent)) return reply({error:'hermesAgentFailed'},400);
   // The Engine first (#1099): the Agent's profile is deleted there, then its row and its Conversations here.
   const removed=await removeAgentForGood(db,{company:body.company,agent:body.agent});
   if(removed.state!=='removed') return reply({error:removed.error},removed.status);
  }
  const {data:agents,error}=await db.from('hermes_agents').select(columns).eq('company_id',body.company).order('name');
  return error?reply({error:'hermesAgentFailed'},500):reply({agents});
 } catch { return reply({error:'hermesAgentFailed'},400); }
}
export const GET=respond;
export const POST=respond;
