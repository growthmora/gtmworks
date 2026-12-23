import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { inReadScope } from '@/lib/engine/handle.mjs';
import { readCompanyMoa } from '@/lib/moa-preset.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's Mixture of Agents (#3707, the Models slice): an Administrator reads what each Agent's profile holds (GET)
// and applies one preset to every Agent (POST): each profile's default preset is written and read back, only with models
// the Company's Providers offer, and nothing is stored (lib/moa-preset.mjs, lib/company-apply.mjs). The answer names each
// Agent's outcome. Only an Administrator, which is_company_owner checks again on the server.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused:Record<string,[string,number]>={invalid:['moaInvalid',400],notAllowed:['moaNotAllowed',403],notEnabled:['moaNotEnabled',400],
 noEngine:['moaFailed',502],failed:['moaFailed',502],unknown:['moaInvalid',400]};
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'moaNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'moaInvalid'},400);
  if(!await routeAllowed(db,'app/api/moa/route.ts','GET',company,user.id)) return reply({error:'moaNotAllowed'},403);
  const readAt=Date.now();
  const read=await inReadScope(()=>readCompanyMoa(db,{company}));
  if(read.state!=='found') { const [error,status]=refused[read.state]??['moaFailed',502]; return reply({error},status); }
  return reply({data:{agents:read.agents,readAt},readAt});
 } catch { return reply({error:'moaFailed'},502); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'moaNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'moaNotAllowed'},403);
  // An Undo names each Agent its apply wrote (#3204): the body has room for every one.
  const raw=await request.text(); if(raw.length>applyBodyLimit) return reply({error:'moaInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)||typeof body.value!=='string') return reply({error:'moaInvalid'},400);
  if(!await routeAllowed(db,'app/api/moa/route.ts','POST',body.company,user.id)) return reply({error:'moaNotAllowed'},403);
  const result=await applyCompanySetting(db,{company:body.company,setting:'moa',value:body.value,undo:body.undo});
  if(result.state!=='applied') { const [error,status]=refused[result.state]??['moaFailed',502]; return reply({error},status); }
  // `savedAt` is when the server finished the apply: the page holds each Agent's value until it reads itself again after
  // that time (app/settings-saved.ts, #663).
  return reply({moa:result.value,agents:result.agents,savedAt:Date.now()});
 } catch { return reply({error:'moaInvalid'},400); }
}
