import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Administrator turns AI on or off for the whole Company from Settings › Company (#3704). The request runs as the
// signed-in person and set_company_ai checks that they are an active Administrator of that Company, as renaming it does. The
// switch reaches the Plan board through the gate (lib/plan-board-gate.mjs, header x-gtmworks-company-ai) and the acts already
// asked (public.plan_board_act_work); the Agents keep working in chats.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'companyAiNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'companyAiNotAllowed'},403);
  const raw=await request.text(); if(raw.length>500) return reply({error:'companyAiFailed'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body.company)||typeof body.enabled!=='boolean') return reply({error:'companyAiFailed'},400);
  if(!await routeAllowed(db,'app/api/company-ai/route.ts','POST',body.company,user.id)) return reply({error:'companyAiNotAllowed'},403);
  const {data,error}=await db.rpc('set_company_ai',{c:body.company,enabled:body.enabled});
  if(error) return error.code==='42501'?reply({error:'companyAiNotAllowed'},403):reply({error:'companyAiFailed'},400);
  return reply({enabled:data===true});
 } catch { return reply({error:'companyAiFailed'},400); }
}
