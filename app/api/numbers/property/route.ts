import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { pickCompanyProperty, readCompanyProperties } from '@/lib/numbers-campaigns.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Which of the Google Analytics app's properties is the Company's (#5160): asked only when its sign-in sees several, as with
// the ad accounts (app/api/numbers/accounts). An Administrator reads the list and picks; the pick is kept by gtmworks's plugin
// in the Company's own Engine profile. It changes what Numbers counts and nothing in the App.
const file='app/api/numbers/property/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanyProperties(db,{company}));
 } catch { return reply({state:'unread'}); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'numbersNotAllowed'},403);
  const raw=await request.text(); if(raw.length>2000) return reply({error:'numbersInvalid'},400);
  let body:{company?:unknown,property?:unknown}|null=null; try { body=JSON.parse(raw); } catch { body=null; }
  const property=body?.property;
  if(!isUuid(body?.company)||typeof property!=='string'||!/^\d{1,32}$/.test(property)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await pickCompanyProperty(db,{company:body.company,property}));
 } catch { return reply({state:'unread'}); }
}
