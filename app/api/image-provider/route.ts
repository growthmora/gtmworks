import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// An Administrator applies the Company's image backend to every Agent (#1131, spec #1126; vault decision 0099): the
// Engine's own picker writes it into each Agent's profile and the read-back names the row the Engine kept, and nothing is
// stored (lib/company-apply.mjs, lib/image-provider.mjs). The answer names each Agent's outcome, so the page says which
// were not written; a person applies again for those. Only an Administrator, which is_company_owner checks again on the
// server.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused:Record<string,[string,number]>={invalid:['imageInvalid',400],notAllowed:['imageNotAllowed',403],notEnabled:['imageNotEnabled',400],
 noEngine:['imageFailed',502],failed:['imageFailed',502],unknown:['imageInvalid',400]};
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'imageNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'imageNotAllowed'},403);
  // An Undo names each Agent its apply wrote (#3204): the body has room for every one.
  const raw=await request.text(); if(raw.length>applyBodyLimit) return reply({error:'imageInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)||typeof body.value!=='string') return reply({error:'imageInvalid'},400);
  if(!await routeAllowed(db,'app/api/image-provider/route.ts','POST',body.company,user.id)) return reply({error:'imageNotAllowed'},403);
  const result=await applyCompanySetting(db,{company:body.company,setting:'imageProvider',value:body.value,undo:body.undo});
  if(result.state!=='applied') { const [error,status]=refused[result.state]??['imageFailed',502]; return reply({error},status); }
  // `savedAt` is when the server finished the apply: the page holds each Agent's value until it reads itself again
  // after that time (app/settings-saved.ts, #663).
  return reply({image:result.value,agents:result.agents,savedAt:Date.now()});
 } catch { return reply({error:'imageInvalid'},400); }
}
