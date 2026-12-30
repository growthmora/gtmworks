import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routePermission } from '@/lib/route-permissions.mjs';
import { changeSavedSignIn } from '@/lib/saved-sign-ins.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's saved sign-ins (#5403, ADR 0098): an Administrator adds, changes or removes one (the list is read with the Settings
// parts, app/api/settings-parts), which lib/saved-sign-ins.mjs checks again and asks of the Engine. The request may carry a
// password, so nothing of it, of the Engine's words or of an error is logged or answered back.
const file='app/api/saved-sign-ins/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'signedOut'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'notAllowed'},403);
  const raw=await request.text(); if(raw.length>20000) return reply({error:'invalid'},400);
  let body:unknown; try { body=JSON.parse(raw); } catch { body=null; }
  if(!body||typeof body!=='object'||!('company' in body)||!isUuid(body.company)) return reply({error:'invalid'},400);
  const company=body.company as string;
  const allowed=await routePermission(db,file,'POST',company,user.id);
  if(allowed!=='allowed') return allowed==='failed'?reply({error:'unreachable'},503):reply({error:'notAllowed'},403);
  const {status,body:answer}=await changeSavedSignIn(db,{...body,company,person:user.id});
  return reply(answer,status);
 } catch { return reply({error:'unsure'},503); }
}
