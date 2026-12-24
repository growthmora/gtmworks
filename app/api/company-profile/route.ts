import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Administrator keeps the Company's short name, website and description from Settings › Company (#3704). The request
// runs as the signed-in person and update_company_profile checks that they are an active Administrator of that Company and
// the three values (2 to 20 lowercase letters, digits or dashes; an http or https address; 280 characters), so another Role
// is refused here whatever the page showed. A value the request leaves out stays as it is kept now. The answer is the three
// as kept, or a catalogue key.
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const refusals:Record<string,string>={companyShortNameInvalid:'companyShortNameInvalid',companyWebsiteInvalid:'companyWebsiteInvalid',companyDescriptionInvalid:'companyDescriptionInvalid'};
const text=(value:unknown)=>value===undefined?undefined:typeof value==='string'?value:value===null?'':null;
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'companyProfileNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'companyProfileNotAllowed'},403);
  const raw=await request.text(); if(raw.length>4000) return reply({error:'companyProfileFailed'},400);
  const body=JSON.parse(raw);
  const shortName=text(body.shortName), website=text(body.website), description=text(body.description);
  if(!isUuid(body.company)||shortName===null||website===null||description===null) return reply({error:'companyProfileFailed'},400);
  if(!await routeAllowed(db,'app/api/company-profile/route.ts','POST',body.company,user.id)) return reply({error:'companyProfileNotAllowed'},403);
  const {data:kept,error:unread}=await db.from('companies').select('short_name,website,description').eq('id',body.company).single();
  if(unread) return reply({error:'companyProfileFailed'},503);
  const {data,error}=await db.rpc('update_company_profile',{c:body.company,new_short_name:shortName??kept.short_name,new_website:website??kept.website,new_description:description??kept.description});
  if(error) return error.code==='42501'?reply({error:'companyProfileNotAllowed'},403):reply({error:refusals[error.message]??'companyProfileFailed'},400);
  return reply(data as object);
 } catch { return reply({error:'companyProfileFailed'},400); }
}
