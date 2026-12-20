import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { readCompanyVideo } from '@/lib/video-provider.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's video backend (#3707, the Models slice): an Administrator reads the backends the Engine can make videos
// with now and what each Agent makes them with (GET), and applies one to every Agent (POST): the Engine's own picker
// writes it into each Agent's profile and the read-back names the row the Engine kept, and nothing is stored
// (lib/video-provider.mjs, lib/company-apply.mjs). The answer names each Agent's outcome. Only an Administrator, which
// is_company_owner checks again on the server.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused:Record<string,[string,number]>={invalid:['videoBackendInvalid',400],notAllowed:['videoBackendNotAllowed',403],notEnabled:['videoBackendNotEnabled',400],
 noEngine:['videoBackendFailed',502],failed:['videoBackendFailed',502],unknown:['videoBackendInvalid',400]};
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'videoBackendNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'videoBackendInvalid'},400);
  if(!await routeAllowed(db,'app/api/video-provider/route.ts','GET',company,user.id)) return reply({error:'videoBackendNotAllowed'},403);
  const readAt=Date.now();
  const read=await readCompanyVideo(db,{company});
  if(read.state!=='found') { const [error,status]=refused[read.state]??['videoBackendFailed',502]; return reply({error},status); }
  // A backend is its row's own name, which is also its key in the picker.
  return reply({data:{options:read.options.map((name:string)=>({key:name,name})),agents:read.agents,readAt},readAt});
 } catch { return reply({error:'videoBackendFailed'},502); }
}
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
