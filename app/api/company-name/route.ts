import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Owner renames the Company from Settings (#26). The request runs as the signed-in person, and the database
// function checks that they are an active Owner of that Company (rename_company), so another Role is refused here
// whatever the page showed them.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'companyRenameNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'companyRenameNotAllowed'},403);
  const raw=await request.text(); if(raw.length>1000) return reply({error:'companyNameInvalid'},400);
  const body=JSON.parse(raw);
  if(!isUuid(body.company)||typeof body.name!=='string') return reply({error:'companyNameInvalid'},400);
  if(!await routeAllowed(db,'app/api/company-name/route.ts','POST',body.company,user.id)) return reply({error:'companyRenameNotAllowed'},403);
  const {data:name,error}=await db.rpc('rename_company',{c:body.company,company_name:body.name});
  if(error) return error.code==='42501'?reply({error:'companyRenameNotAllowed'},403):error.message==='companyNameInvalid'?reply({error:'companyNameInvalid'},400):reply({error:'companyNameFailed'},503);
  return reply({name});
 } catch { return reply({error:'companyNameFailed'},503); }
}
