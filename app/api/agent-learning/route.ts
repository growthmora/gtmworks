import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { changeAgentCurator, readAgentLearning } from '@/lib/agent-learning.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What an Agent's Learning tab shows past its Skills (#3707, lib/agent-learning.mjs): what it learned and when, and the
// curator that tidies its Skills, read for any Member who sees the Agent. A Manager or an Administrator pauses, resumes or
// runs the curator with POST, as /curator in a chat allows them (#3736); the database checks that again and holds the
// change for its Company log row (hold_agent_change, check_agent_setting).
const file='app/api/agent-learning/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
function refused(state:string) {
 if(state==='invalid') return reply({error:'learningInvalid'},400);
 if(state==='notAllowed') return reply({error:'learningNotAllowed'},403);
 if(state==='missing') return reply({error:'learningNotFound'},404);
 if(state==='notOwn') return reply({error:'learningShared'},409);
 if(state==='noEngine') return reply({error:'learningNoEngine'},409);
 return reply({error:'learningFailed'},state==='unreachable'?503:502);
}
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'learningNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company'); const agent=request.nextUrl.searchParams.get('agent');
  if(!isUuid(company)||!isUuid(agent)) return refused('invalid');
  if(!await routeAllowed(db,file,'GET',company,user.id)) return refused('notAllowed');
  const read=await readAgentLearning(db,{company,agent});
  return read.state==='found'?reply(read):refused(read.state);
 } catch { return reply({error:'learningFailed'},500); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'learningNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return refused('notAllowed');
  const raw=await request.text(); if(raw.length>2000) return refused('invalid');
  let body:{company?:unknown,agent?:unknown,action?:unknown}|null=null;
  try { const parsed=JSON.parse(raw); body=parsed&&typeof parsed==='object'&&!Array.isArray(parsed)?parsed:null; } catch { body=null; }
  if(!body||!isUuid(body.company)||!isUuid(body.agent)) return refused('invalid');
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return refused('notAllowed');
  const changed=await changeAgentCurator(db,{company:body.company,agent:body.agent,action:body.action});
  return ['paused','resumed','started'].includes(changed.state)?reply({state:changed.state}):refused(changed.state);
 } catch { return reply({error:'learningFailed'},500); }
}
