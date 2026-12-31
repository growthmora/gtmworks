import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { stopAgent } from '@/lib/agent-stop';
import { renderOf } from '@/lib/open-turns-read.mjs';
import { isUuid } from '@/lib/uuid.mjs';
import { crossSiteWrite } from '@/lib/app-origin.mjs';

// A Manager stops what an Agent is running now from its page (#3997). The page names the Agent alone; the server finds its
// open Turns and stops them through the Engine's own stop. No Conversation id is answered or named.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refuse=(error:string,status:number)=>reply({error},status);

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return refuse('agentStopNotAllowed',401);
  if(crossSiteWrite(request.headers)) return refuse('agentStopNotAllowed',403);
  let body: unknown; try { body=await request.json(); } catch { return refuse('agentStopFailed',400); }
  if(!body||typeof body!=='object'||Array.isArray(body)) return refuse('agentStopFailed',400);
  const {company: asked,agent: of}=body as Record<string,unknown>;
  if(!isUuid(asked)||!isUuid(of)) return refuse('agentStopFailed',400);
  const company=asked, agent=of;
  if(!await routeAllowed(db,'app/api/agent-stop/route.ts','POST',company,user.id)) return refuse('agentStopNotAllowed',403);
  const stopped=await stopAgent(db,{company,agent,person:user.id,render:renderOf(request.headers)});
  if(stopped.state==='unreachable') return refuse('agentStopUnreachable',503);
  if(stopped.state==='failed') return refuse('agentStopFailed',502);
  return reply({stopped:stopped.stopped,...stopped.held?{held:true}:{}});
 } catch { return refuse('agentStopFailed',500); }
}
