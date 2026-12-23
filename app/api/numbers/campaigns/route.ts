import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readCompanyCampaigns } from '@/lib/numbers-campaigns.mjs';
import { parsePeriod } from '@/lib/numbers.mjs';
import { knownZone } from '@/lib/time-zone.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// The Company's campaigns (#4200): each one's spend from its connected Meta Ads app beside its leads, sales and revenue from its
// Odoo app, for the period. Money: an Administrator and a Manager only, as the spend is. A GET: nothing in either App changes.
const file='app/api/numbers/campaigns/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const query=request.nextUrl.searchParams; const company=query.get('company');
  if(!isUuid(company)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanyCampaigns(db,{company,days:parsePeriod(query.get('period'))==='30'?30:7,zone:knownZone(query.get('tz'))}));
 } catch { return reply({state:'unread'}); }
}
