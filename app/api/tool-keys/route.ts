import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { supabaseConfig } from '@/lib/supabase-config';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { changeToolKey, readToolKeys } from '@/lib/tool-keys.mjs';

// The keys a Company's tools use (#1132): an Administrator reads the Engine's list of them and whether each is set, and
// enters, replaces or removes one, which lib/tool-keys.mjs checks again on the server and passes straight to the Engine.
// The request carries a key, so nothing from the request, the Engine or an error is logged or answered back. The read
// answers in the shape a Settings part does (app/settings-part-read.tsx): its data and when the read started.
const file='app/api/tool-keys/route.ts';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const service=()=>createClient(supabaseConfig.url,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'toolKeyNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(typeof company!=='string'||!uuid.test(company)) return reply({error:'toolKeyInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'toolKeyNotAllowed'},403);
  const readAt=Date.now();
  return reply({data:await readToolKeys(db,service(),{company}),readAt});
 } catch { return reply({error:'toolKeyFailed'},502); }
}
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'toolKeyNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'toolKeyNotAllowed'},403);
  const raw=await request.text(); if(raw.length>8000) return reply({error:'toolKeyInvalid'},400);
  const body=JSON.parse(raw);
  if(typeof body?.company!=='string'||!uuid.test(body.company)) return reply({error:'toolKeyInvalid'},400);
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return reply({error:'toolKeyNotAllowed'},403);
  const result=await changeToolKey(db,service(),{company:body.company,name:body.name,intent:body.intent,value:body.value});
  return reply(result.status===200?{...result.body,savedAt:Date.now()}:result.body,result.status);
 } catch { return reply({error:'toolKeyInvalid'},400); }
}
