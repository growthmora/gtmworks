import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's video backend (#3707, the Models slice): an Administrator applies the backend every Agent makes
// videos with (read with the Settings parts, app/api/settings-parts): the Engine's own picker
// writes it into each Agent's profile and the read-back names the row the Engine kept, and nothing is stored
// (lib/video-provider.mjs, lib/company-apply.mjs). The answer names each Agent's outcome. Only an Administrator, which
// is_company_owner checks again on the server.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused:Record<string,[string,number]>={invalid:['videoBackendInvalid',400],notAllowed:['videoBackendNotAllowed',403],notEnabled:['videoBackendNotEnabled',400],
 noEngine:['videoBackendFailed',502],failed:['videoBackendFailed',502],unknown:['videoBackendInvalid',400]};
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'videoBackendNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'videoBackendNotAllowed'},403);
  // An Undo names each Agent its apply wrote (#3204): the body has room for every one.
  const raw=await request.text(); if(raw.length>applyBodyLimit) return reply({error:'videoBackendInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)||typeof body.value!=='string') return reply({error:'videoBackendInvalid'},400);
  if(!await routeAllowed(db,'app/api/video-provider/route.ts','POST',body.company,user.id)) return reply({error:'videoBackendNotAllowed'},403);
  const result=await applyCompanySetting(db,{company:body.company,setting:'videoProvider',value:body.value,undo:body.undo});
  if(result.state!=='applied') { const [error,status]=refused[result.state]??['videoBackendFailed',502]; return reply({error},status); }
  // `savedAt` is when the server finished the apply: the page holds each Agent's value until it reads itself again after
  // that time (app/settings-saved.ts, #663).
  return reply({video:result.value,agents:result.agents,savedAt:Date.now()});
 } catch { return reply({error:'videoBackendInvalid'},400); }
}
