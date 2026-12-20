import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { applyBodyLimit, applyCompanySetting } from '@/lib/company-apply.mjs';
import { readCompanyWebSearch } from '@/lib/web-search.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's web search (#3707, the Tools and safety slice): an Administrator reads the backends the Engine can search
// with now and what each Agent searches with (GET), and applies one to every Agent (POST): the Engine's own picker writes
// it into each Agent's profile and the read-back names the backend a search resolves to, and nothing is stored
// (lib/web-search.mjs, lib/company-apply.mjs). The answer names each Agent's outcome. Only an Administrator, which
// is_company_owner checks again on the server.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refused:Record<string,[string,number]>={invalid:['webSearchInvalid',400],notAllowed:['webSearchNotAllowed',403],notEnabled:['webSearchNotEnabled',400],
 noEngine:['webSearchFailed',502],failed:['webSearchFailed',502],unknown:['webSearchInvalid',400]};
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'webSearchNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'webSearchInvalid'},400);
  if(!await routeAllowed(db,'app/api/web-search/route.ts','GET',company,user.id)) return reply({error:'webSearchNotAllowed'},403);
  const readAt=Date.now();
  const read=await readCompanyWebSearch(db,{company});
  if(read.state!=='found') { const [error,status]=refused[read.state]??['webSearchFailed',502]; return reply({error},status); }
  return reply({data:{options:read.options,agents:read.agents,readAt},readAt});
 } catch { return reply({error:'webSearchFailed'},502); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'webSearchNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'webSearchNotAllowed'},403);
  // An Undo names each Agent its apply wrote (#3204): the body has room for every one.
  const raw=await request.text(); if(raw.length>applyBodyLimit) return reply({error:'webSearchInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body?.company)||typeof body.value!=='string') return reply({error:'webSearchInvalid'},400);
  if(!await routeAllowed(db,'app/api/web-search/route.ts','POST',body.company,user.id)) return reply({error:'webSearchNotAllowed'},403);
  const result=await applyCompanySetting(db,{company:body.company,setting:'webSearch',value:body.value,undo:body.undo});
  if(result.state!=='applied') { const [error,status]=refused[result.state]??['webSearchFailed',502]; return reply({error},status); }
  // `savedAt` is when the server finished the apply: the page holds each Agent's value until it reads itself again after
  // that time (app/settings-saved.ts, #663).
  return reply({search:result.value,agents:result.agents,savedAt:Date.now()});
 } catch { return reply({error:'webSearchInvalid'},400); }
}
