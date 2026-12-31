import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { companyEffortOf, companyEfforts } from '@/lib/engine-effort.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's default thinking level for a new Agent (#3986): gtmworks keeps it itself, as the Engine has no setting
// that gives a new profile a level. Any Member reads it with the Company's row (app/c/[slug]/settings/screen-read.ts); only the Owner
// changes it here, and set_company_default_effort checks that Role again. `savedAt` lets the settings row hold the new
// level until the page is read again (app/settings-saved.ts, #661).
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'companyEffortNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'companyEffortNotAllowed'},403);
  const raw=await request.text(); if(raw.length>500) return reply({error:'companyEffortInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body.company)||typeof body.effort!=='string'||companyEffortOf(body.effort)!==body.effort||!companyEfforts.includes(body.effort)) return reply({error:'companyEffortInvalid'},400);
  if(!await routeAllowed(db,'app/api/company-effort/route.ts','POST',body.company,user.id)) return reply({error:'companyEffortNotAllowed'},403);
  const {data,error}=await db.rpc('set_company_default_effort',{c:body.company,effort:body.effort});
  if(error) return error.code==='42501'?reply({error:'companyEffortNotAllowed'},403):reply({error:'companyEffortInvalid'},400);
  return reply({effort:companyEffortOf(data),savedAt:Date.now()});
 } catch { return reply({error:'companyEffortInvalid'},400); }
}
