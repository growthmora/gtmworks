import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// An Administrator applies a Fallback model, or None, to every Agent of the Company (#937, spec #935): it is written into
// each Agent's profile in the Engine and read back, and nothing is stored (lib/company-apply.mjs). The answer names each
// Agent's outcome, so the page says which were not written; a person applies again for those. Only an Administrator,
// which is_company_owner checks again on the server.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused:Record<string,[string,number]>={invalid:['fallbackInvalid',400],notAllowed:['fallbackNotAllowed',403],notEnabled:['settingModelNotEnabled',400],
 noEngine:['fallbackFailed',502],failed:['fallbackFailed',502],unknown:['fallbackInvalid',400]};
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'fallbackNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'fallbackNotAllowed'},403);
  // An Undo names each Agent its apply wrote (#3204): the body has room for every one.
  const raw=await request.text(); if(raw.length>applyBodyLimit) return reply({error:'fallbackInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)||!(body.value===null||typeof body.value==='string')) return reply({error:'fallbackInvalid'},400);
  if(!await routeAllowed(db,'app/api/fallback-model/route.ts','POST',body.company,user.id)) return reply({error:'fallbackNotAllowed'},403);
  const result=await applyCompanySetting(db,{company:body.company,setting:'fallbackModel',value:body.value,undo:body.undo});
  if(result.state!=='applied') { const [error,status]=refused[result.state]??['fallbackFailed',502]; return reply({error},status); }
  // `savedAt` is when the server finished the apply: the page holds each Agent's value until it reads itself again
  // after that time (app/settings-saved.ts, #663).
  return reply({model:result.value,agents:result.agents,savedAt:Date.now()});
 } catch { return reply({error:'fallbackInvalid'},400); }
}
