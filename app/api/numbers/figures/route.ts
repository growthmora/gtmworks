import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { pressCompanyFigure, readCompanyFigures } from '@/lib/numbers-figures.mjs';
import type { Press } from '@/lib/engine/figures.mjs';
import { knownZone } from '@/lib/time-zone.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's Saved figures and its Targets (#5940). Money: an Administrator and a Manager only. `fresh` names the Saved figure whose App
// is asked again now. POST is an Administrator's press: a figure switched on or off, a correction put in place or declined, a Target, and
// the Agent that looks after one. No Agent's tool reaches it. Nothing in the App changes.
const file='app/api/numbers/figures/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const keyed=(value:unknown):value is string=>typeof value==='string'&&/^\w{1,64}$/.test(value);
const pressOf=(body:Record<string,unknown>|null):Press|null=>{
 const {do:act,key,version,window,number,unit,only,profile}=body??{};
 if(!keyed(key)) return null;
 if(act==='switch_on'||act==='put_in_place'||act==='take_off') return Number.isSafeInteger(version)?{do:act,key,version:version as number}:null;
 if(act==='looks_after') return typeof profile==='string'&&/^[\w-]{1,100}$/.test(profile)?{do:act,key,profile}:null;
 if(act!=='target'||window!=='week'&&window!=='month') return null;
 // A Target's number is its own digits: one of JavaScript's would be rounded on the way.
 if(number!==null&&(typeof number!=='string'||!/^\d{1,15}(\.\d{1,4})?$/.test(number))||unit!==undefined&&(typeof unit!=='string'||!/^[A-Z]{3}$/.test(unit))) return null;
 return {do:act,key,window,number,unit,only:only===true};
};

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const query=request.nextUrl.searchParams; const company=query.get('company'),fresh=query.get('fresh')??undefined;
  if(!isUuid(company)||fresh!==undefined&&!keyed(fresh)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanyFigures(db,{company,fresh,zone:knownZone(query.get('tz'))}));
 } catch { return reply({state:'unread'}); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'numbersNotAllowed'},403);
  const raw=await request.text(); if(raw.length>2000) return reply({error:'numbersInvalid'},400);
  let body:Record<string,unknown>|null=null; try { body=JSON.parse(raw); } catch { body=null; }
  const act=pressOf(body);
  if(!isUuid(body?.company)||!act) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await pressCompanyFigure(db,{company:body.company,act,zone:knownZone(body.tz)}));
 } catch { return reply({state:'unread'}); }
}
