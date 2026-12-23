import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { crossSiteWrite } from '@/lib/app-origin.mjs';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readCompanySales, saveCompanySalesRule } from '@/lib/numbers-sales.mjs';
import type { SalesRule } from '@/lib/engine/sales.mjs';
import { parsePeriod } from '@/lib/numbers.mjs';
import { knownZone } from '@/lib/time-zone.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's leads, sales and revenue (#4199), totalled by its connected Odoo app for the period and the one before it.
// Money: an Administrator and a Manager only. `fresh=1` asks the App again, as the spend's route does, and `tz` is the
// reader's time zone, whose days are the Company's while its main Agent has none set. POST replaces the
// rule of what counts as a sale and as a lead, an Administrator's alone; the plugin keeps it once Odoo has counted by it. `was` is
// the rule they were shown, so that another Administrator's change meanwhile is not lost; a page open since before an update sends none.
// Nothing in the App changes.
const file='app/api/numbers/sales/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});
const text=(value:unknown):value is string=>typeof value==='string'&&value.length<=2000;
type Part=Record<string,unknown>|null|undefined;
// A rule as the page writes one, null for a part that is the rule a Company starts with; undefined for anything else.
const ruleOf=(value:unknown):SalesRule|undefined=>{
 const {sales,leads}=(value??{}) as {sales?:Part,leads?:Part};
 if(sales===undefined||leads===undefined||sales&&(!text(sales.filter)||!text(sales.date))||leads&&!text(leads.filter)) return undefined;
 return {sales:sales&&{filter:sales.filter as string,date:sales.date as string},leads:leads&&{filter:leads.filter as string}};
};

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const query=request.nextUrl.searchParams; const company=query.get('company');
  if(!isUuid(company)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanySales(db,{company,days:parsePeriod(query.get('period'))==='30'?30:7,zone:knownZone(query.get('tz')),fresh:query.get('fresh')==='1'}));
 } catch { return reply({state:'unread'}); }
}

export async function POST(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  if(!request.headers.get('content-type')?.startsWith('application/json')||crossSiteWrite(request.headers)) return reply({error:'numbersNotAllowed'},403);
  const raw=await request.text(); if(raw.length>20000) return reply({error:'numbersInvalid'},400);
  let body:Record<string,unknown>|null=null; try { body=JSON.parse(raw); } catch { body=null; }
  const rule=ruleOf(body),was=ruleOf(body?.was);
  if(!isUuid(body?.company)||!rule||body?.was!==undefined&&!was) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'POST',body.company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await saveCompanySalesRule(db,{company:body.company,rule,was,zone:knownZone(body.tz)}));
 } catch { return reply({state:'unread'}); }
}
