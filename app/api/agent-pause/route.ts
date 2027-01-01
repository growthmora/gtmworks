import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { serviceDb } from '@/lib/company-engine.mjs';
import { agentEngine } from '@/lib/engine/handle.mjs';
import { pressPause } from '@/lib/agent-pauses.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// A Manager or an Administrator pauses the Company's Agents, or the one Agent named, and lifts it (#5938, ADR 0105). The stop is the
// Engine's; the database keeps who pressed, when and why before this answers, so the page's next read has it.
const file='app/api/agent-pause/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('signedOut',401);
  if(crossSiteWrite(request.headers)) return refuse('agentPauseNotAllowed',403);
  let body:unknown; try { body=await request.json(); } catch { return refuse('agentPauseFailed',400); }
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('agentPauseFailed',400);
  const {company,agent,act,reason=''}=body as Record<string,unknown>;
  if(!isUuid(company)||agent!==undefined&&!isUuid(agent)||act!=='pause'&&act!=='lift'||typeof reason!=='string'||reason.length>300) return refuse('agentPauseFailed',400);
  const allowed=await routePermission(db,file,'POST',company,user.id);
  if(allowed==='failed') return refuse('agentPauseFailed',503);
  if(allowed!=='allowed') return refuse('agentPauseNotAllowed',403);
  let profile:string|undefined;
  if(agent!==undefined) {
   const found=await agentEngine(db,{company,agent:agent as string});
   if(found.state==='missing') return refuse('agentPauseFailed',404);
   if(found.state!=='found') return refuse('agentPauseFailed',503);
   profile=found.agent.profile;
  }
  const done=await pressPause(serviceDb(),{company,person:user.id,act,reason,...(profile?{profile}:{})});
  if(done.state==='older') return refuse('agentsOlder',409);
  if(done.state!=='done') return refuse('agentPauseFailed',done.state==='missing'?404:503);
  return reply({changed:done.changed});
 } catch { return refuse('agentPauseFailed',500); }
}
