import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { pickCompanyAdAccounts, readCompanyAdAccounts } from '@/lib/numbers-spend.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// Which of the Meta Ads app's ad accounts are the Company's (#4198): one sign-in often sees several businesses'. An
// Administrator reads the list and picks; the pick is kept by gtmworks's plugin in the Company's own Engine profile. It
// changes what Numbers counts and nothing in the App. `was` is what they were shown as picked, so that another person's change
// meanwhile stays; a page open since before an update sends none.
const file='app/api/numbers/accounts/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const ids=(value:unknown):value is string[]=>Array.isArray(value)&&value.length<=500&&value.every(one=>typeof one==='string'&&/^\d{1,32}$/.test(one));

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const company=request.nextUrl.searchParams.get('company');
  if(!isUuid(company)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanyAdAccounts(db,{company}));
 } catch { return reply({state:'unread'}); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'numbersNotAllowed'},403);
  const raw=await request.text(); if(raw.length>20000) return reply({error:'numbersInvalid'},400);
  let body:{company?:unknown,accounts?:unknown,was?:unknown}|null=null; try { body=JSON.parse(raw); } catch { body=null; }
  const {accounts,was}=body??{};
  if(!isUuid(body?.company)||!ids(accounts)||was!==undefined&&!ids(was)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await pickCompanyAdAccounts(db,{company:body.company,accounts,was}));
 } catch { return reply({state:'unread'}); }
}
