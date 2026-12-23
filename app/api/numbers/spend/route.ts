import { NextRequest, NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';
import { routeAllowed } from '@/lib/route-permissions.mjs';
import { readCompanyAdSpend } from '@/lib/numbers-spend.mjs';
import { parsePeriod } from '@/lib/numbers.mjs';
import { knownZone } from '@/lib/time-zone.mjs';
import { isUuid } from '@/lib/uuid.mjs';

// What the Company spent on ads (#4198), read from its connected Meta Ads app by its Engine, for the period and the one
// before it. Money: an Administrator and a Manager only, whatever the page shows. `fresh=1` asks the App again; without it
// a reading made shortly before is given (gtmworks-plugin/ad_spend.py KEPT_FOR). A GET: nothing in the App changes.
const file='app/api/numbers/spend/route.ts';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'no-store'}});

export async function GET(request:NextRequest) {
 try {
  const db=await supabase(); const {data:{user}}=await db.auth.getUser();
  if(!user) return reply({error:'numbersNotAllowed'},401);
  const query=request.nextUrl.searchParams; const company=query.get('company');
  if(!isUuid(company)) return reply({error:'numbersInvalid'},400);
  if(!await routeAllowed(db,file,'GET',company,user.id)) return reply({error:'numbersNotAllowed'},403);
  return reply(await readCompanyAdSpend(db,{company,days:parsePeriod(query.get('period'))==='30'?30:7,zone:knownZone(query.get('tz')),fresh:query.get('fresh')==='1'}));
 } catch { return reply({state:'unread'}); }
}
